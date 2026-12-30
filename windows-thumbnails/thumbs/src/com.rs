//! COM plumbing: an IThumbnailProvider that Explorer loads (in its isolated thumbnail
//! process) for the registered file types, plus self-registration under HKEY_CURRENT_USER.

use std::ffi::c_void;
use std::sync::atomic::{AtomicIsize, Ordering};
use std::sync::Mutex;

use windows::core::{implement, Interface, Ref, BOOL, GUID, HRESULT, PCWSTR, PWSTR};
use windows::Win32::Foundation::{CLASS_E_CLASSNOTAVAILABLE, CLASS_E_NOAGGREGATION, E_FAIL, E_POINTER, E_UNEXPECTED, ERROR_SUCCESS, HMODULE, S_FALSE, S_OK};
use windows::Win32::Graphics::Gdi::{CreateDIBSection, BITMAPINFO, BITMAPINFOHEADER, BI_RGB, DIB_RGB_COLORS, HBITMAP};
use windows::Win32::System::Com::{CoTaskMemFree, IClassFactory, IClassFactory_Impl, IStream, STATFLAG_DEFAULT, STATSTG};
use windows::Win32::System::LibraryLoader::GetModuleFileNameW;
use windows::Win32::System::Registry::{
    RegCloseKey, RegDeleteKeyW, RegDeleteTreeW, RegGetValueW, RegOpenKeyExW, RegQueryInfoKeyW, RegSetKeyValueW, HKEY, HKEY_CLASSES_ROOT, HKEY_CURRENT_USER, KEY_READ, REG_SZ, RRF_RT_REG_SZ,
};
use windows::Win32::System::SystemServices::DLL_PROCESS_ATTACH;
use windows::Win32::UI::Shell::PropertiesSystem::{IInitializeWithStream, IInitializeWithStream_Impl};
use windows::Win32::UI::Shell::{AssocQueryStringW, ASSOCF_NONE, ASSOCSTR_EXECUTABLE, IThumbnailProvider, IThumbnailProvider_Impl, SHChangeNotify, SHCNE_ASSOCCHANGED, SHCNF_IDLIST, WTSAT_ARGB, WTS_ALPHATYPE};

/// {F58CA90F-3A2F-4AD3-BC36-F8370C1368B4}
pub const CLSID_PROVIDER: GUID = GUID::from_u128(0xf58ca90f_3a2f_4ad3_bc36_f8370c1368b4);
const CLSID_STR: &str = "{F58CA90F-3A2F-4AD3-BC36-F8370C1368B4}";
const THUMBNAIL_HANDLER: &str = "{e357fccd-a995-4576-b01f-234630154e96}"; // IThumbnailProvider
const NAME: &str = "SuperLite Thumbnails";

use crate::app::EXTENSIONS;

static MODULE: AtomicIsize = AtomicIsize::new(0);

#[no_mangle]
extern "system" fn DllMain(hinst: HMODULE, reason: u32, _: *mut c_void) -> BOOL {
    if reason == DLL_PROCESS_ATTACH {
        MODULE.store(hinst.0 as isize, Ordering::Relaxed);
    }
    true.into()
}

// ------------------------------------------------------------------ provider
#[implement(IThumbnailProvider, IInitializeWithStream)]
struct Provider {
    file: Mutex<Option<(Vec<u8>, Option<String>)>>,
}

impl IInitializeWithStream_Impl for Provider_Impl {
    fn Initialize(&self, pstream: Ref<IStream>, _grfmode: u32) -> windows::core::Result<()> {
        let stream = pstream.ok()?;
        let mut slot = self.file.lock().map_err(|_| E_UNEXPECTED)?;
        if slot.is_some() {
            return Err(E_UNEXPECTED.into()); // already initialised
        }
        let mut st = STATSTG::default();
        let mut name = None;
        if unsafe { stream.Stat(&mut st, STATFLAG_DEFAULT) }.is_ok() && !st.pwcsName.is_null() {
            name = unsafe { st.pwcsName.to_string() }.ok();
            unsafe { CoTaskMemFree(Some(st.pwcsName.0 as *const c_void)) };
        }
        // The start is enough, however big the file is
        let mut data = vec![0u8; crate::READ];
        let mut have = 0;
        while have < data.len() {
            let mut read = 0u32;
            let hr = unsafe { stream.Read(data[have..].as_mut_ptr() as *mut c_void, (data.len() - have) as u32, Some(&mut read)) };
            if hr.is_err() {
                return Err(hr.into());
            }
            if read == 0 {
                break;
            }
            have += read as usize;
        }
        data.truncate(have);
        *slot = Some((data, name));
        Ok(())
    }
}

impl IThumbnailProvider_Impl for Provider_Impl {
    fn GetThumbnail(&self, cx: u32, phbmp: *mut HBITMAP, pdwalpha: *mut WTS_ALPHATYPE) -> windows::core::Result<()> {
        if phbmp.is_null() || pdwalpha.is_null() {
            return Err(E_POINTER.into());
        }
        let file = self.file.lock().map_err(|_| E_UNEXPECTED)?.take().ok_or(E_UNEXPECTED)?;
        // never let a bad file take down Explorer's thumbnail process
        let img = std::panic::catch_unwind(|| crate::thumbnail(&file.0, file.1.as_deref(), cx))
            .ok()
            .flatten()
            .ok_or(E_FAIL)?;
        unsafe {
            *phbmp = to_hbitmap(&img)?;
            *pdwalpha = WTSAT_ARGB;
        }
        Ok(())
    }
}

fn to_hbitmap(img: &crate::Image) -> windows::core::Result<HBITMAP> {
    let bmi = BITMAPINFO {
        bmiHeader: BITMAPINFOHEADER {
            biSize: std::mem::size_of::<BITMAPINFOHEADER>() as u32,
            biWidth: img.w as i32,
            biHeight: -(img.h as i32), // top-down
            biPlanes: 1,
            biBitCount: 32,
            biCompression: BI_RGB.0,
            ..Default::default()
        },
        ..Default::default()
    };
    let mut bits: *mut c_void = std::ptr::null_mut();
    let hbmp = unsafe { CreateDIBSection(None, &bmi, DIB_RGB_COLORS, &mut bits, None, 0)? };
    if bits.is_null() {
        return Err(E_FAIL.into());
    }
    unsafe { std::ptr::copy_nonoverlapping(img.bgra.as_ptr(), bits as *mut u8, img.bgra.len()) };
    Ok(hbmp)
}

// ------------------------------------------------------------------ class factory
#[implement(IClassFactory)]
struct Factory;

impl IClassFactory_Impl for Factory_Impl {
    fn CreateInstance(&self, outer: Ref<windows::core::IUnknown>, riid: *const GUID, ppv: *mut *mut c_void) -> windows::core::Result<()> {
        if ppv.is_null() {
            return Err(E_POINTER.into());
        }
        unsafe { *ppv = std::ptr::null_mut() };
        if !outer.is_null() {
            return Err(CLASS_E_NOAGGREGATION.into());
        }
        let unk: windows::core::IUnknown = Provider { file: Mutex::new(None) }.into();
        unsafe { unk.query(riid, ppv) }.ok()
    }

    fn LockServer(&self, _lock: BOOL) -> windows::core::Result<()> {
        Ok(())
    }
}

#[no_mangle]
extern "system" fn DllGetClassObject(rclsid: *const GUID, riid: *const GUID, ppv: *mut *mut c_void) -> HRESULT {
    if ppv.is_null() || rclsid.is_null() {
        return E_POINTER;
    }
    unsafe { *ppv = std::ptr::null_mut() };
    if unsafe { *rclsid } != CLSID_PROVIDER {
        return CLASS_E_CLASSNOTAVAILABLE;
    }
    let factory: IClassFactory = Factory.into();
    unsafe { factory.query(riid, ppv) }
}

#[no_mangle]
extern "system" fn DllCanUnloadNow() -> HRESULT {
    S_FALSE // tiny DLL; stay loaded for the life of the thumbnail process
}

// ------------------------------------------------------------------ registration (per user)
fn wide(s: &str) -> Vec<u16> {
    s.encode_utf16().chain(Some(0)).collect()
}

fn set(key: &str, name: Option<&str>, value: &str) -> windows::core::Result<()> {
    let (k, v) = (wide(key), wide(value));
    let n = name.map(wide);
    let err = unsafe {
        RegSetKeyValueW(
            HKEY_CURRENT_USER,
            PCWSTR(k.as_ptr()),
            n.as_ref().map_or(PCWSTR::null(), |n| PCWSTR(n.as_ptr())),
            REG_SZ.0,
            Some(v.as_ptr() as *const c_void),
            (v.len() * 2) as u32,
        )
    };
    if err == ERROR_SUCCESS { Ok(()) } else { Err(err.to_hresult().into()) }
}

fn get(root: HKEY, key: &str, name: Option<&str>) -> Option<String> {
    let k = wide(key);
    let n = name.map(wide);
    let mut buf = [0u16; 260];
    let mut len = (buf.len() * 2) as u32;
    let err = unsafe { RegGetValueW(root, PCWSTR(k.as_ptr()), n.as_ref().map_or(PCWSTR::null(), |n| PCWSTR(n.as_ptr())), RRF_RT_REG_SZ, None, Some(buf.as_mut_ptr() as *mut c_void), Some(&mut len)) };
    (err == ERROR_SUCCESS).then(|| String::from_utf16_lossy(&buf[..(len as usize / 2).saturating_sub(1)]))
}

fn delete_tree(key: &str) {
    let k = wide(key);
    unsafe { let _ = RegDeleteTreeW(HKEY_CURRENT_USER, PCWSTR(k.as_ptr())); }
    // RegDeleteTreeW leaves the (now empty) key itself; remove it too
    unsafe { let _ = RegDeleteKeyW(HKEY_CURRENT_USER, PCWSTR(k.as_ptr())); }
}

fn delete_if_empty(key: &str) {
    let k = wide(key);
    let mut h = HKEY::default();
    let (mut keys, mut values) = (0u32, 0u32);
    let empty = unsafe {
        RegOpenKeyExW(HKEY_CURRENT_USER, PCWSTR(k.as_ptr()), None, KEY_READ, &mut h) == ERROR_SUCCESS && {
            let known = RegQueryInfoKeyW(h, None, None, None, Some(&mut keys), None, None, Some(&mut values), None, None, None, None) == ERROR_SUCCESS;
            let _ = RegCloseKey(h);
            known && keys == 0 && values == 0
        }
    };
    if empty {
        unsafe { let _ = RegDeleteKeyW(HKEY_CURRENT_USER, PCWSTR(k.as_ptr())); }
    }
}

fn module_path() -> Option<String> {
    let mut buf = vec![0u16; 32768];
    let h = HMODULE(MODULE.load(Ordering::Relaxed) as *mut c_void);
    let n = unsafe { GetModuleFileNameW(Some(h), &mut buf) } as usize;
    (n > 0 && n < buf.len()).then(|| String::from_utf16_lossy(&buf[..n]))
}

/// The program that opens this type.
fn opener(ext: &str) -> Option<String> {
    let e = wide(ext);
    let mut buf = [0u16; 1024];
    let mut len = buf.len() as u32;
    let hr = unsafe { AssocQueryStringW(ASSOCF_NONE, ASSOCSTR_EXECUTABLE, PCWSTR(e.as_ptr()), PCWSTR::null(), Some(PWSTR(buf.as_mut_ptr())), &mut len) };
    hr.is_ok().then(|| String::from_utf16_lossy(&buf[..(len as usize).saturating_sub(1)]).to_lowercase())
}

/// Does something else already draw previews for this type? Then it keeps doing so.
fn taken(ext: &str) -> bool {
    let handler = |root: HKEY, key: &str| get(root, &format!("{key}\\ShellEx\\{THUMBNAIL_HANDLER}"), None).is_some_and(|v| !v.eq_ignore_ascii_case(CLSID_STR));
    let program = get(HKEY_CLASSES_ROOT, ext, None).filter(|p| !p.is_empty());
    let other = handler(HKEY_CLASSES_ROOT, ext) || handler(HKEY_CLASSES_ROOT, &format!("SystemFileAssociations\\{ext}")) || program.is_some_and(|p| handler(HKEY_CLASSES_ROOT, &p));
    // To Windows .ts and .mts are video, but if they don't open in a video player here, they're TypeScript.
    // This only covers up Windows' own setting, which is back once ours is removed.
    let typescript = matches!(ext, ".ts" | ".mts")
        && !handler(HKEY_CURRENT_USER, &format!("Software\\Classes\\{ext}"))
        && opener(ext).is_some_and(|app| [".mp4", ".mkv", ".mov", ".avi", ".m2ts"].iter().all(|v| opener(v).as_ref() != Some(&app)));
    other && !typescript
}

fn register() -> windows::core::Result<()> {
    let path = module_path().ok_or(E_FAIL)?;
    let clsid = format!("Software\\Classes\\CLSID\\{CLSID_STR}");
    set(&clsid, None, NAME)?;
    set(&format!("{clsid}\\InprocServer32"), None, &path)?;
    set(&format!("{clsid}\\InprocServer32"), Some("ThreadingModel"), "Apartment")?;
    for ext in EXTENSIONS.iter().map(|e| format!(".{e}")) {
        if !taken(&ext) {
            set(&format!("Software\\Classes\\{ext}\\ShellEx\\{THUMBNAIL_HANDLER}"), None, CLSID_STR)?;
        }
    }
    unsafe { SHChangeNotify(SHCNE_ASSOCCHANGED, SHCNF_IDLIST, None, None) };
    Ok(())
}

fn unregister() {
    for ext in EXTENSIONS {
        let ext = format!("Software\\Classes\\.{ext}");
        let key = format!("{ext}\\ShellEx\\{THUMBNAIL_HANDLER}");
        // only remove the handler if it is still ours, and the keys made for it if nothing else uses them
        if get(HKEY_CURRENT_USER, &key, None).is_some_and(|v| v.eq_ignore_ascii_case(CLSID_STR)) {
            delete_tree(&key);
            delete_if_empty(&format!("{ext}\\ShellEx"));
            delete_if_empty(&ext);
        }
    }
    delete_tree(&format!("Software\\Classes\\CLSID\\{CLSID_STR}"));
    unsafe { SHChangeNotify(SHCNE_ASSOCCHANGED, SHCNF_IDLIST, None, None) };
}

#[no_mangle]
extern "system" fn DllRegisterServer() -> HRESULT {
    match register() {
        Ok(()) => S_OK,
        Err(e) => e.code(),
    }
}

#[no_mangle]
extern "system" fn DllUnregisterServer() -> HRESULT {
    unregister();
    S_OK
}
