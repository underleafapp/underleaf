// CI check for UnderleafThumbnails.dll on Windows:
//   thumbnail-test.exe <dll> <file.underleaf> [--shell] [out.bmp]
// Loads the handler directly and draws a 256 px thumbnail; with --shell also asks Explorer's own
// thumbnail machinery for one, which works only once the app has registered the handler.

#define WIN32_LEAN_AND_MEAN
#include <windows.h>
#include <shlobj.h>
#include <shobjidl.h>
#include <shlwapi.h>
#include <thumbcache.h>
#include <cstdio>
#include <cstring>

static const CLSID CLSID_UnderleafThumbnails = {0x6c3b4c1e, 0x8e0b, 0x4e83, {0x9c, 0x1f, 0x3d, 0x5a, 0x2b, 0x7e, 0x91, 0xa4}};
typedef HRESULT(STDAPICALLTYPE* GetClassObject)(REFCLSID, REFIID, void**);

/** Size of the bitmap and how many of its pixels are not white (the text). */
static bool Inspect(HBITMAP bitmap, const wchar_t* label, const wchar_t* save) {
  BITMAP info;
  if (!GetObjectW(bitmap, sizeof(info), &info)) { wprintf(L"%ls: no bitmap\n", label); return false; }
  BITMAPINFO bmi = {};
  bmi.bmiHeader.biSize = sizeof(BITMAPINFOHEADER);
  bmi.bmiHeader.biWidth = info.bmWidth;
  bmi.bmiHeader.biHeight = -info.bmHeight;
  bmi.bmiHeader.biPlanes = 1;
  bmi.bmiHeader.biBitCount = 32;
  bmi.bmiHeader.biCompression = BI_RGB;
  size_t count = static_cast<size_t>(info.bmWidth) * info.bmHeight;
  auto* pixels = new unsigned char[count * 4];
  HDC dc = GetDC(nullptr);
  GetDIBits(dc, bitmap, 0, info.bmHeight, pixels, &bmi, DIB_RGB_COLORS);
  ReleaseDC(nullptr, dc);
  size_t ink = 0;
  for (size_t p = 0; p < count; p++) if (pixels[p * 4] < 200) ink++;
  wprintf(L"%ls: %dx%d, %zu dark pixels\n", label, info.bmWidth, info.bmHeight, ink);
  if (save) {
    BITMAPFILEHEADER file = {};
    file.bfType = 0x4D42;
    file.bfOffBits = sizeof(BITMAPFILEHEADER) + sizeof(BITMAPINFOHEADER);
    file.bfSize = file.bfOffBits + static_cast<DWORD>(count * 4);
    FILE* out = _wfopen(save, L"wb");
    if (out) {
      fwrite(&file, sizeof(file), 1, out);
      fwrite(&bmi.bmiHeader, sizeof(BITMAPINFOHEADER), 1, out);
      fwrite(pixels, 4, count, out);
      fclose(out);
    }
  }
  delete[] pixels;
  return info.bmHeight > 0 && ink > 50;
}

int wmain(int argc, wchar_t** argv) {
  if (argc < 3) { wprintf(L"usage: thumbnail-test <dll> <file> [--shell] [out.bmp]\n"); return 2; }
  bool shell = argc > 3 && wcscmp(argv[3], L"--shell") == 0;
  const wchar_t* save = argc > 4 ? argv[4] : (argc > 3 && !shell ? argv[3] : nullptr);
  CoInitializeEx(nullptr, COINIT_APARTMENTTHREADED);
  HMODULE module = LoadLibraryW(argv[1]);
  if (!module) { wprintf(L"cannot load %ls (%lu)\n", argv[1], GetLastError()); return 1; }
  auto get = reinterpret_cast<GetClassObject>(GetProcAddress(module, "DllGetClassObject"));
  if (!get || !GetProcAddress(module, "RefreshAssociations")) { wprintf(L"missing exports\n"); return 1; }
  IClassFactory* factory = nullptr;
  if (FAILED(get(CLSID_UnderleafThumbnails, IID_PPV_ARGS(&factory)))) { wprintf(L"no class factory\n"); return 1; }
  IInitializeWithStream* init = nullptr;
  if (FAILED(factory->CreateInstance(nullptr, IID_PPV_ARGS(&init)))) { wprintf(L"no instance\n"); return 1; }
  IStream* stream = nullptr;
  if (FAILED(SHCreateStreamOnFileEx(argv[2], STGM_READ | STGM_SHARE_DENY_NONE, 0, FALSE, nullptr, &stream))) { wprintf(L"cannot read %ls\n", argv[2]); return 1; }
  if (FAILED(init->Initialize(stream, STGM_READ))) { wprintf(L"Initialize failed\n"); return 1; }
  IThumbnailProvider* provider = nullptr;
  if (FAILED(init->QueryInterface(IID_PPV_ARGS(&provider)))) { wprintf(L"no IThumbnailProvider\n"); return 1; }
  HBITMAP bitmap = nullptr;
  WTS_ALPHATYPE alpha;
  HRESULT hr = provider->GetThumbnail(256, &bitmap, &alpha);
  if (FAILED(hr) || !bitmap) { wprintf(L"GetThumbnail failed 0x%08lx\n", hr); return 1; }
  bool ok = Inspect(bitmap, L"handler", save);
  DeleteObject(bitmap);
  provider->Release();
  init->Release();
  stream->Release();
  factory->Release();

  if (shell) {
    wchar_t full[MAX_PATH];
    GetFullPathNameW(argv[2], MAX_PATH, full, nullptr);
    IShellItemImageFactory* images = nullptr;
    if (FAILED(SHCreateItemFromParsingName(full, nullptr, IID_PPV_ARGS(&images)))) { wprintf(L"no shell item\n"); return 1; }
    HBITMAP fromShell = nullptr;
    hr = images->GetImage(SIZE{256, 256}, SIIGBF_THUMBNAILONLY, &fromShell);
    if (FAILED(hr) || !fromShell) { wprintf(L"Explorer has no thumbnail for it: 0x%08lx (is the handler registered?)\n", hr); return 1; }
    ok = Inspect(fromShell, L"explorer", nullptr) && ok;
    DeleteObject(fromShell);
    images->Release();
  }
  CoUninitialize();
  return ok ? 0 : 1;
}
