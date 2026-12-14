// The CFPlugIn boilerplate every Spotlight importer has: a factory that hands Spotlight an object
// whose one method is UnderleafGetMetadataForFile (GetMetadataForFile.m).

#include <CoreFoundation/CoreFoundation.h>
#include <CoreFoundation/CFPlugInCOM.h>
#include <CoreServices/CoreServices.h>

// Must match CFPlugInFactories in Info.plist.
#define PLUGIN_ID "0E4C3C55-7C1B-4F7A-9B0D-2C6A1E8F5D31"

extern Boolean UnderleafGetMetadataForFile(void *thisInterface, CFMutableDictionaryRef attributes, CFStringRef contentTypeUTI, CFStringRef pathToFile);

typedef struct {
  MDImporterInterfaceStruct *conduitInterface;
  CFUUIDRef factoryID;
  UInt32 refCount;
} ImporterType;

static HRESULT QueryInterface(void *thisInstance, REFIID iid, LPVOID *ppv);
static ULONG AddRef(void *thisInstance);
static ULONG Release(void *thisInstance);

static MDImporterInterfaceStruct interfaceTable = {
  NULL,
  QueryInterface,
  AddRef,
  Release,
  UnderleafGetMetadataForFile,
};

static ImporterType *AllocImporter(CFUUIDRef factoryID) {
  ImporterType *instance = (ImporterType *)malloc(sizeof(ImporterType));
  instance->conduitInterface = malloc(sizeof(MDImporterInterfaceStruct));
  memcpy(instance->conduitInterface, &interfaceTable, sizeof(MDImporterInterfaceStruct));
  instance->factoryID = CFRetain(factoryID);
  CFPlugInAddInstanceForFactory(factoryID);
  instance->refCount = 1;
  return instance;
}

static void DeallocImporter(ImporterType *instance) {
  CFUUIDRef factoryID = instance->factoryID;
  free(instance->conduitInterface);
  free(instance);
  if (factoryID) {
    CFPlugInRemoveInstanceForFactory(factoryID);
    CFRelease(factoryID);
  }
}

static HRESULT QueryInterface(void *thisInstance, REFIID iid, LPVOID *ppv) {
  CFUUIDRef interfaceID = CFUUIDCreateFromUUIDBytes(kCFAllocatorDefault, iid);
  ImporterType *instance = (ImporterType *)thisInstance;
  if (CFEqual(interfaceID, kMDImporterInterfaceID) || CFEqual(interfaceID, IUnknownUUID)) {
    instance->conduitInterface->AddRef(thisInstance);
    *ppv = thisInstance;
    CFRelease(interfaceID);
    return S_OK;
  }
  *ppv = NULL;
  CFRelease(interfaceID);
  return E_NOINTERFACE;
}

static ULONG AddRef(void *thisInstance) {
  return ++((ImporterType *)thisInstance)->refCount;
}

static ULONG Release(void *thisInstance) {
  ImporterType *instance = (ImporterType *)thisInstance;
  if (--instance->refCount == 0) {
    DeallocImporter(instance);
    return 0;
  }
  return instance->refCount;
}

// Named in Info.plist's CFPlugInFactories.
void *UnderleafImporterFactory(CFAllocatorRef allocator, CFUUIDRef typeID) {
  (void)allocator;
  if (CFEqual(typeID, kMDImporterTypeID)) {
    CFUUIDRef factoryID = CFUUIDCreateFromString(kCFAllocatorDefault, CFSTR(PLUGIN_ID));
    ImporterType *result = AllocImporter(factoryID);
    CFRelease(factoryID);
    return result;
  }
  return NULL;
}
