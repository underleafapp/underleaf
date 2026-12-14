// Spotlight importer: gives Spotlight an Underleaf document's title, authors and text, so searching
// for words in a document finds it, and Finder shows its title.

#import <CoreServices/CoreServices.h>
#import <Foundation/Foundation.h>

static void AppendText(id node, NSMutableString *out) {
  if (![node isKindOfClass:[NSDictionary class]]) return;
  NSDictionary *element = node;
  id leaf = element[@"text"];
  if ([leaf isKindOfClass:[NSString class]]) { [out appendString:leaf]; return; }
  id tex = element[@"texExpression"];
  if ([tex isKindOfClass:[NSString class]]) { [out appendString:tex]; [out appendString:@" "]; }
  id children = element[@"children"];
  if (![children isKindOfClass:[NSArray class]]) return;
  for (id child in (NSArray *)children) AppendText(child, out);
}

Boolean UnderleafGetMetadataForFile(void *thisInterface, CFMutableDictionaryRef attributes, CFStringRef contentTypeUTI, CFStringRef pathToFile) {
  (void)thisInterface;
  (void)contentTypeUTI;
  @autoreleasepool {
    NSData *data = [NSData dataWithContentsOfFile:(__bridge NSString *)pathToFile options:NSDataReadingMappedIfSafe error:nil];
    if (!data) return FALSE;
    id root = [NSJSONSerialization JSONObjectWithData:data options:0 error:nil];
    if (![root isKindOfClass:[NSDictionary class]]) return FALSE;
    NSMutableDictionary *out = (__bridge NSMutableDictionary *)attributes;

    id title = root[@"title"];
    if ([title isKindOfClass:[NSString class]] && [(NSString *)title length] > 0) {
      out[(NSString *)kMDItemTitle] = title;
      out[(NSString *)kMDItemDisplayName] = title;
    }

    NSMutableArray *authors = [NSMutableArray array];
    id front = [root[@"publishing"] isKindOfClass:[NSDictionary class]] ? root[@"publishing"][@"frontMatter"] : nil;
    id list = [front isKindOfClass:[NSDictionary class]] ? front[@"authors"] : nil;
    if ([list isKindOfClass:[NSArray class]]) {
      for (id author in (NSArray *)list) {
        if ([author isKindOfClass:[NSString class]]) [authors addObject:author];
        else if ([author isKindOfClass:[NSDictionary class]] && [author[@"name"] isKindOfClass:[NSString class]]) [authors addObject:author[@"name"]];
      }
    }
    if (authors.count) out[(NSString *)kMDItemAuthors] = authors;

    NSMutableString *text = [NSMutableString string];
    id content = root[@"content"];
    if ([content isKindOfClass:[NSArray class]]) {
      for (id block in (NSArray *)content) {
        AppendText(block, text);
        [text appendString:@"\n"];
        if (text.length > 2000000) break;
      }
    }
    out[(NSString *)kMDItemTextContent] = text;

    NSISO8601DateFormatter *dates = [[NSISO8601DateFormatter alloc] init];
    dates.formatOptions = NSISO8601DateFormatWithInternetDateTime | NSISO8601DateFormatWithFractionalSeconds;
    for (NSArray *pair in @[@[@"createdAt", (NSString *)kMDItemContentCreationDate], @[@"updatedAt", (NSString *)kMDItemContentModificationDate]]) {
      id value = root[pair[0]];
      if (![value isKindOfClass:[NSString class]]) continue;
      NSDate *date = [dates dateFromString:value];
      if (!date) {
        NSISO8601DateFormatter *plain = [[NSISO8601DateFormatter alloc] init];
        date = [plain dateFromString:value];
      }
      if (date) out[pair[1]] = date;
    }
    return TRUE;
  }
}
