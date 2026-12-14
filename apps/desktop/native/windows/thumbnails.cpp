// Explorer thumbnails for Underleaf documents (`.underleaf`, V2 JSON): a small portrait page with the
// document's title and first lines, drawn with GDI. An in-process COM server (IThumbnailProvider with
// IInitializeWithStream) that the app registers for the current user at start
// (apps/desktop/src/file-types.ts). Built by scripts/build-windows-thumbnails.ts with MSVC.

#define WIN32_LEAN_AND_MEAN
#define NOMINMAX
#include <windows.h>
#include <shlobj.h>
#include <shlwapi.h>
#include <thumbcache.h>
#include <new>
#include <string>
#include <utility>
#include <vector>

// {6C3B4C1E-8E0B-4E83-9C1F-3D5A2B7E91A4}, also in file-types.ts.
static const CLSID CLSID_UnderleafThumbnails = {0x6c3b4c1e, 0x8e0b, 0x4e83, {0x9c, 0x1f, 0x3d, 0x5a, 0x2b, 0x7e, 0x91, 0xa4}};
static const size_t MAX_BYTES = 32u * 1024u * 1024u;

static long g_objects = 0;
static long g_locks = 0;

// ---- a small JSON reader -----------------------------------------------------------

struct Json {
  enum Kind { Null, Bool, Number, String, Array, Object } kind = Null;
  bool flag = false;
  std::wstring text;
  std::vector<Json> items;
  std::vector<std::pair<std::wstring, Json>> fields;

  const Json* get(const wchar_t* key) const {
    if (kind != Object) return nullptr;
    for (const auto& field : fields)
      if (field.first == key) return &field.second;
    return nullptr;
  }
};

class Reader {
 public:
  Reader(const std::string& data) : s_(data), i_(0) {}

  bool parse(Json& out) {
    skip();
    if (!value(out, 0)) return false;
    return true;
  }

 private:
  const std::string& s_;
  size_t i_;

  void skip() {
    while (i_ < s_.size() && (s_[i_] == ' ' || s_[i_] == '\n' || s_[i_] == '\r' || s_[i_] == '\t')) i_++;
  }

  static void append(std::wstring& out, unsigned code) {
    if (code >= 0x10000) {
      code -= 0x10000;
      out.push_back(static_cast<wchar_t>(0xD800 + (code >> 10)));
      out.push_back(static_cast<wchar_t>(0xDC00 + (code & 0x3FF)));
    } else {
      out.push_back(static_cast<wchar_t>(code));
    }
  }

  bool hex4(unsigned& code) {
    if (i_ + 4 > s_.size()) return false;
    code = 0;
    for (int k = 0; k < 4; k++) {
      char c = s_[i_++];
      code <<= 4;
      if (c >= '0' && c <= '9') code |= c - '0';
      else if (c >= 'a' && c <= 'f') code |= c - 'a' + 10;
      else if (c >= 'A' && c <= 'F') code |= c - 'A' + 10;
      else return false;
    }
    return true;
  }

  bool string(std::wstring& out) {
    if (i_ >= s_.size() || s_[i_] != '"') return false;
    i_++;
    while (i_ < s_.size()) {
      unsigned char c = static_cast<unsigned char>(s_[i_++]);
      if (c == '"') return true;
      if (c == '\\') {
        if (i_ >= s_.size()) return false;
        char e = s_[i_++];
        switch (e) {
          case 'n': out.push_back(L'\n'); break;
          case 't': out.push_back(L'\t'); break;
          case 'r': break;
          case 'b': case 'f': break;
          case 'u': {
            unsigned code;
            if (!hex4(code)) return false;
            if (code >= 0xD800 && code < 0xDC00 && i_ + 6 <= s_.size() && s_[i_] == '\\' && s_[i_ + 1] == 'u') {
              i_ += 2;
              unsigned low;
              if (!hex4(low)) return false;
              code = 0x10000 + ((code - 0xD800) << 10) + (low - 0xDC00);
            }
            append(out, code);
            break;
          }
          default: out.push_back(static_cast<wchar_t>(e));
        }
        continue;
      }
      // UTF-8
      unsigned code = c;
      int more = 0;
      if (c >= 0xF0) { code = c & 0x07; more = 3; }
      else if (c >= 0xE0) { code = c & 0x0F; more = 2; }
      else if (c >= 0xC0) { code = c & 0x1F; more = 1; }
      for (int k = 0; k < more && i_ < s_.size(); k++) code = (code << 6) | (static_cast<unsigned char>(s_[i_++]) & 0x3F);
      append(out, code);
    }
    return false;
  }

  bool value(Json& out, int depth) {
    if (depth > 256 || i_ >= s_.size()) return false;
    char c = s_[i_];
    if (c == '{') {
      out.kind = Json::Object;
      i_++;
      skip();
      if (i_ < s_.size() && s_[i_] == '}') { i_++; return true; }
      for (;;) {
        skip();
        std::wstring key;
        if (!string(key)) return false;
        skip();
        if (i_ >= s_.size() || s_[i_] != ':') return false;
        i_++;
        skip();
        out.fields.emplace_back(std::move(key), Json());
        if (!value(out.fields.back().second, depth + 1)) return false;
        skip();
        if (i_ < s_.size() && s_[i_] == ',') { i_++; continue; }
        if (i_ < s_.size() && s_[i_] == '}') { i_++; return true; }
        return false;
      }
    }
    if (c == '[') {
      out.kind = Json::Array;
      i_++;
      skip();
      if (i_ < s_.size() && s_[i_] == ']') { i_++; return true; }
      for (;;) {
        skip();
        out.items.emplace_back();
        if (!value(out.items.back(), depth + 1)) return false;
        skip();
        if (i_ < s_.size() && s_[i_] == ',') { i_++; continue; }
        if (i_ < s_.size() && s_[i_] == ']') { i_++; return true; }
        return false;
      }
    }
    if (c == '"') {
      out.kind = Json::String;
      return string(out.text);
    }
    if (s_.compare(i_, 4, "true") == 0) { out.kind = Json::Bool; out.flag = true; i_ += 4; return true; }
    if (s_.compare(i_, 5, "false") == 0) { out.kind = Json::Bool; i_ += 5; return true; }
    if (s_.compare(i_, 4, "null") == 0) { i_ += 4; return true; }
    out.kind = Json::Number;
    size_t start = i_;
    while (i_ < s_.size() && strchr("+-0123456789.eE", s_[i_])) i_++;
    return i_ > start;
  }
};

// ---- the document's text ------------------------------------------------------------

struct Line {
  std::wstring text;
  bool heading;
};

static void TextOf(const Json& node, std::wstring& out) {
  if (node.kind != Json::Object) return;
  if (const Json* leaf = node.get(L"text"); leaf && leaf->kind == Json::String) { out += leaf->text; return; }
  if (const Json* tex = node.get(L"texExpression"); tex && tex->kind == Json::String) { out += tex->text; return; }
  if (const Json* children = node.get(L"children"); children && children->kind == Json::Array)
    for (const auto& child : children->items) TextOf(child, out);
}

static std::wstring Trim(const std::wstring& text) {
  size_t a = text.find_first_not_of(L" \t\n\r");
  if (a == std::wstring::npos) return L"";
  size_t b = text.find_last_not_of(L" \t\n\r");
  std::wstring line = text.substr(a, b - a + 1);
  for (auto& c : line) if (c == L'\n' || c == L'\t') c = L' ';
  return line;
}

struct Document {
  std::wstring title;
  std::vector<Line> lines;
};

static bool ReadDocument(const std::string& data, Document& doc) {
  Json root;
  if (!Reader(data).parse(root) || root.kind != Json::Object) return false;
  if (const Json* title = root.get(L"title"); title && title->kind == Json::String) doc.title = Trim(title->text);
  const Json* content = root.get(L"content");
  if (!content || content->kind != Json::Array) return false;
  for (const auto& block : content->items) {
    std::wstring text;
    TextOf(block, text);
    text = Trim(text);
    if (text.empty()) continue;
    const Json* type = block.get(L"type");
    bool heading = type && type->kind == Json::String && type->text.size() == 2 && type->text[0] == L'h' && type->text[1] >= L'1' && type->text[1] <= L'6';
    doc.lines.push_back({text, heading});
    if (doc.lines.size() >= 30) break;
  }
  return true;
}

// ---- drawing ------------------------------------------------------------------------

static HFONT MakeFont(int height, int weight, const wchar_t* face) {
  return CreateFontW(-height, 0, 0, 0, weight, FALSE, FALSE, FALSE, DEFAULT_CHARSET, OUT_DEFAULT_PRECIS, CLIP_DEFAULT_PRECIS, ANTIALIASED_QUALITY, DEFAULT_PITCH, face);
}

/** A portrait page `cx` pixels tall with the title and first lines. */
static HBITMAP DrawPage(const Document& doc, UINT cx) {
  int height = static_cast<int>(cx < 16 ? 16 : cx);
  int width = height * 707 / 1000;
  BITMAPINFO info = {};
  info.bmiHeader.biSize = sizeof(BITMAPINFOHEADER);
  info.bmiHeader.biWidth = width;
  info.bmiHeader.biHeight = -height;
  info.bmiHeader.biPlanes = 1;
  info.bmiHeader.biBitCount = 32;
  info.bmiHeader.biCompression = BI_RGB;
  void* bits = nullptr;
  HDC screen = GetDC(nullptr);
  HDC dc = CreateCompatibleDC(screen);
  ReleaseDC(nullptr, screen);
  HBITMAP bitmap = CreateDIBSection(dc, &info, DIB_RGB_COLORS, &bits, nullptr, 0);
  if (!bitmap || !dc) {
    if (dc) DeleteDC(dc);
    if (bitmap) DeleteObject(bitmap);
    return nullptr;
  }
  HGDIOBJ previous = SelectObject(dc, bitmap);
  RECT page = {0, 0, width, height};
  HBRUSH white = CreateSolidBrush(RGB(255, 255, 255));
  FillRect(dc, &page, white);
  DeleteObject(white);
  HBRUSH edge = CreateSolidBrush(RGB(218, 218, 218));
  FrameRect(dc, &page, edge);
  DeleteObject(edge);

  SetBkMode(dc, TRANSPARENT);
  double scale = width / 200.0;
  int margin = static_cast<int>(16 * scale);
  int y = margin;
  int right = width - margin;
  auto paragraph = [&](const std::wstring& text, HFONT font, COLORREF color, int maxLines) {
    if (y >= height - margin) return;
    HGDIOBJ old = SelectObject(dc, font);
    TEXTMETRICW metrics;
    GetTextMetricsW(dc, &metrics);
    int lineHeight = metrics.tmHeight + metrics.tmExternalLeading;
    RECT box = {margin, y, right, y};
    DrawTextW(dc, text.c_str(), static_cast<int>(text.size()), &box, DT_CALCRECT | DT_WORDBREAK | DT_NOPREFIX | DT_EDITCONTROL);
    int textHeight = box.bottom - box.top;
    if (textHeight > lineHeight * maxLines) textHeight = lineHeight * maxLines;
    if (y + textHeight > height - margin) textHeight = ((height - margin - y) / lineHeight) * lineHeight;
    if (textHeight > 0) {
      RECT draw = {margin, y, right, y + textHeight};
      SetTextColor(dc, color);
      DrawTextW(dc, text.c_str(), static_cast<int>(text.size()), &draw, DT_WORDBREAK | DT_NOPREFIX | DT_EDITCONTROL | DT_END_ELLIPSIS);
      y += textHeight + static_cast<int>(4 * scale);
    } else {
      y = height;
    }
    SelectObject(dc, old);
  };

  HFONT titleFont = MakeFont(static_cast<int>(15 * scale), FW_SEMIBOLD, L"Segoe UI");
  HFONT headingFont = MakeFont(static_cast<int>(8.5 * scale), FW_SEMIBOLD, L"Segoe UI");
  HFONT bodyFont = MakeFont(static_cast<int>(7 * scale), FW_NORMAL, L"Segoe UI");
  if (!doc.title.empty()) {
    paragraph(doc.title, titleFont, RGB(20, 20, 20), 3);
    y += static_cast<int>(4 * scale);
  }
  for (const auto& line : doc.lines) {
    if (y >= height - margin) break;
    if (line.heading) paragraph(line.text, headingFont, RGB(20, 20, 20), 2);
    else paragraph(line.text, bodyFont, RGB(80, 80, 80), 6);
  }
  DeleteObject(titleFont);
  DeleteObject(headingFont);
  DeleteObject(bodyFont);
  SelectObject(dc, previous);
  DeleteDC(dc);

  // GDI leaves the alpha byte at zero: the page is opaque.
  GdiFlush();
  auto* pixel = static_cast<BYTE*>(bits);
  for (int p = 0; p < width * height; p++) pixel[p * 4 + 3] = 255;
  return bitmap;
}

// ---- COM ----------------------------------------------------------------------------

class ThumbnailProvider : public IInitializeWithStream, public IThumbnailProvider {
 public:
  ThumbnailProvider() : refs_(1) { InterlockedIncrement(&g_objects); }

  IFACEMETHODIMP QueryInterface(REFIID riid, void** ppv) override {
    static const QITAB table[] = {
        QITABENT(ThumbnailProvider, IInitializeWithStream),
        QITABENT(ThumbnailProvider, IThumbnailProvider),
        {nullptr, 0},
    };
    return QISearch(this, table, riid, ppv);
  }
  IFACEMETHODIMP_(ULONG) AddRef() override { return InterlockedIncrement(&refs_); }
  IFACEMETHODIMP_(ULONG) Release() override {
    ULONG count = InterlockedDecrement(&refs_);
    if (count == 0) delete this;
    return count;
  }

  IFACEMETHODIMP Initialize(IStream* stream, DWORD) override {
    if (!stream) return E_INVALIDARG;
    if (!data_.empty()) return HRESULT_FROM_WIN32(ERROR_ALREADY_INITIALIZED);
    char buffer[64 * 1024];
    for (;;) {
      ULONG read = 0;
      HRESULT hr = stream->Read(buffer, sizeof(buffer), &read);
      if (FAILED(hr)) return hr;
      if (read == 0) break;
      data_.append(buffer, read);
      if (data_.size() > MAX_BYTES) return E_OUTOFMEMORY;
      if (hr == S_FALSE) break;
    }
    return S_OK;
  }

  IFACEMETHODIMP GetThumbnail(UINT cx, HBITMAP* bitmap, WTS_ALPHATYPE* alpha) override {
    if (!bitmap || !alpha) return E_POINTER;
    *bitmap = nullptr;
    Document doc;
    if (!ReadDocument(data_, doc)) return E_FAIL;
    *bitmap = DrawPage(doc, cx);
    *alpha = WTSAT_RGB;
    return *bitmap ? S_OK : E_OUTOFMEMORY;
  }

 private:
  ~ThumbnailProvider() { InterlockedDecrement(&g_objects); }
  long refs_;
  std::string data_;
};

class Factory : public IClassFactory {
 public:
  IFACEMETHODIMP QueryInterface(REFIID riid, void** ppv) override {
    static const QITAB table[] = {QITABENT(Factory, IClassFactory), {nullptr, 0}};
    return QISearch(this, table, riid, ppv);
  }
  IFACEMETHODIMP_(ULONG) AddRef() override { return 2; }
  IFACEMETHODIMP_(ULONG) Release() override { return 1; }
  IFACEMETHODIMP CreateInstance(IUnknown* outer, REFIID riid, void** ppv) override {
    if (outer) return CLASS_E_NOAGGREGATION;
    auto* provider = new (std::nothrow) ThumbnailProvider();
    if (!provider) return E_OUTOFMEMORY;
    HRESULT hr = provider->QueryInterface(riid, ppv);
    provider->Release();
    return hr;
  }
  IFACEMETHODIMP LockServer(BOOL lock) override {
    if (lock) InterlockedIncrement(&g_locks);
    else InterlockedDecrement(&g_locks);
    return S_OK;
  }
};

static Factory g_factory;

STDAPI DllGetClassObject(REFCLSID clsid, REFIID riid, void** ppv) {
  if (!ppv) return E_POINTER;
  *ppv = nullptr;
  if (!IsEqualCLSID(clsid, CLSID_UnderleafThumbnails)) return CLASS_E_CLASSNOTAVAILABLE;
  return g_factory.QueryInterface(riid, ppv);
}

STDAPI DllCanUnloadNow() {
  return g_objects == 0 && g_locks == 0 ? S_OK : S_FALSE;
}

/** `rundll32 UnderleafThumbnails.dll,RefreshAssociations`: tells Explorer the file types changed. */
extern "C" void CALLBACK RefreshAssociations(HWND, HINSTANCE, LPSTR, int) {
  SHChangeNotify(SHCNE_ASSOCCHANGED, SHCNF_IDLIST, nullptr, nullptr);
}

BOOL APIENTRY DllMain(HMODULE module, DWORD reason, LPVOID) {
  if (reason == DLL_PROCESS_ATTACH) DisableThreadLibraryCalls(module);
  return TRUE;
}
