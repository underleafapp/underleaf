// CI check for the Spotlight importer: loads UnderleafSpotlight.mdimporter as Spotlight does (its
// CFPlugIn factory) and asks it for a document's attributes. Spotlight's own `mdimport -t` is used too
// where the machine's Spotlight server is running.
//   clang -fobjc-arc importer-test.m -framework Foundation -framework CoreServices -o importer-test
//   ./importer-test UnderleafSpotlight.mdimporter doc.underleaf [expected…]

#include <CoreFoundation/CoreFoundation.h>
#include <CoreFoundation/CFPlugInCOM.h>
#import <CoreServices/CoreServices.h>
#import <Foundation/Foundation.h>

int main(int argc, const char *argv[]) {
  @autoreleasepool {
    if (argc < 3) { fprintf(stderr, "usage: importer-test <importer> <file> [expected…]\n"); return 2; }
    NSURL *url = [NSURL fileURLWithPath:@(argv[1])];
    CFPlugInRef plugin = CFPlugInCreate(kCFAllocatorDefault, (__bridge CFURLRef)url);
    if (!plugin) { fprintf(stderr, "the importer does not load as a plug-in\n"); return 1; }
    CFArrayRef factories = CFPlugInFindFactoriesForPlugInTypeInPlugIn(kMDImporterTypeID, plugin);
    if (!factories || CFArrayGetCount(factories) == 0) { fprintf(stderr, "no Spotlight importer factory in it\n"); return 1; }
    CFUUIDRef factory = CFArrayGetValueAtIndex(factories, 0);
    IUnknownVTbl **unknown = (IUnknownVTbl **)CFPlugInInstanceCreate(kCFAllocatorDefault, factory, kMDImporterTypeID);
    if (!unknown) { fprintf(stderr, "the factory made nothing\n"); return 1; }
    MDImporterInterfaceStruct **importer = NULL;
    (*unknown)->QueryInterface(unknown, CFUUIDGetUUIDBytes(kMDImporterInterfaceID), (LPVOID *)&importer);
    (*unknown)->Release(unknown);
    if (!importer) { fprintf(stderr, "no importer interface\n"); return 1; }
    NSMutableDictionary *attributes = [NSMutableDictionary dictionary];
    Boolean ok = (*importer)->ImporterImportData(importer, (__bridge CFMutableDictionaryRef)attributes, CFSTR("xyz.underleaf.document"), (__bridge CFStringRef)@(argv[2]));
    (*importer)->Release(importer);
    if (!ok) { fprintf(stderr, "the importer refused the file\n"); return 1; }
    NSString *dump = [attributes description];
    printf("%s\n", dump.UTF8String);
    int missing = 0;
    for (int i = 3; i < argc; i++) {
      if ([dump rangeOfString:@(argv[i])].location == NSNotFound) { fprintf(stderr, "missing: %s\n", argv[i]); missing++; }
    }
    return missing ? 1 : 0;
  }
}
