//! The bits of Win32 the shell needs that Tauri does not cover the way we
//! want: moving a window in one call, staying above the taskbar,
//! the screens and their work areas, and the cursor position.

use std::mem::{size_of, zeroed};
use windows_sys::Win32::{
    Foundation::{BOOL, HWND, LPARAM, POINT, RECT},
    Graphics::Gdi::{
        EnumDisplayMonitors, GetMonitorInfoW, MonitorFromPoint, HDC, HMONITOR, MONITORINFO, MONITORINFOEXW,
        MONITOR_DEFAULTTONEAREST, MONITOR_DEFAULTTOPRIMARY,
    },
    UI::HiDpi::{GetDpiForMonitor, MDT_EFFECTIVE_DPI},
    UI::WindowsAndMessaging::{
        GetCursorPos, IsWindowVisible, MessageBoxW, SetWindowPos, MB_ICONERROR, MB_OK, HWND_TOPMOST, SWP_NOACTIVATE, SWP_NOMOVE,
        SWP_NOOWNERZORDER, SWP_NOSIZE, SWP_NOZORDER,
    },
};

pub type Hwnd = HWND;

/// A screen. `ox`, `oy` (its top-left corner) are physical pixels;
/// `width`, `height` and `floor` (the top edge of the taskbar) are DIPs,
/// the units the page works in.
#[derive(Clone, Copy, PartialEq, Debug)]
pub struct Geometry {
    pub ox: i32,
    pub oy: i32,
    pub sf: f64,
    pub width: f64,
    pub height: f64,
    pub floor: f64,
}

/// A screen's geometry and its Windows device name (`\\.\DISPLAY2`), which
/// is how the cat's home screen is remembered.
fn describe(mon: HMONITOR) -> (Geometry, String) {
    unsafe {
        let mut mi: MONITORINFOEXW = zeroed();
        mi.monitorInfo.cbSize = size_of::<MONITORINFOEXW>() as u32;
        GetMonitorInfoW(mon, &mut mi as *mut MONITORINFOEXW as *mut MONITORINFO);
        let (mut dx, mut dy) = (96u32, 96u32);
        if GetDpiForMonitor(mon, MDT_EFFECTIVE_DPI, &mut dx, &mut dy) != 0 {
            dx = 96;
        }
        let sf = dx as f64 / 96.0;
        let r = mi.monitorInfo.rcMonitor;
        let w = mi.monitorInfo.rcWork;
        let len = mi.szDevice.iter().position(|&c| c == 0).unwrap_or(mi.szDevice.len());
        let geometry = Geometry {
            ox: r.left,
            oy: r.top,
            sf,
            width: (r.right - r.left) as f64 / sf,
            height: (r.bottom - r.top) as f64 / sf,
            floor: (w.bottom - r.top) as f64 / sf,
        };
        (geometry, String::from_utf16_lossy(&mi.szDevice[..len]))
    }
}

pub fn primary() -> (Geometry, String) {
    describe(unsafe { MonitorFromPoint(POINT { x: 0, y: 0 }, MONITOR_DEFAULTTOPRIMARY) })
}

/// The screen a point (physical pixels) is on, or the nearest one.
pub fn at(x: i32, y: i32) -> (Geometry, String) {
    describe(unsafe { MonitorFromPoint(POINT { x, y }, MONITOR_DEFAULTTONEAREST) })
}

/// The screen with this device name; the primary one if it is not
/// connected (or no name was saved).
pub fn home(name: Option<&str>) -> (Geometry, String) {
    if let Some(name) = name {
        if let Some(found) = monitors().into_iter().map(describe).find(|(_, n)| n == name) {
            return found;
        }
    }
    primary()
}

fn monitors() -> Vec<HMONITOR> {
    unsafe extern "system" fn each(mon: HMONITOR, _: HDC, _: *mut RECT, data: LPARAM) -> BOOL {
        (*(data as *mut Vec<HMONITOR>)).push(mon);
        1
    }
    let mut list: Vec<HMONITOR> = Vec::new();
    unsafe {
        EnumDisplayMonitors(std::ptr::null_mut(), std::ptr::null(), Some(each), &mut list as *mut Vec<HMONITOR> as LPARAM);
    }
    list
}

/// Cursor position in physical pixels.
pub fn cursor() -> (i32, i32) {
    unsafe {
        let mut p = POINT { x: 0, y: 0 };
        GetCursorPos(&mut p);
        (p.x, p.y)
    }
}

pub fn place(hwnd: Hwnd, x: i32, y: i32, w: i32, h: i32) {
    unsafe {
        SetWindowPos(hwnd, std::ptr::null_mut(), x, y, w, h, SWP_NOZORDER | SWP_NOACTIVATE | SWP_NOOWNERZORDER);
    }
}

/// Back to the top of the topmost windows (the taskbar can end up above us).
pub fn topmost(hwnd: Hwnd) {
    unsafe {
        SetWindowPos(hwnd, HWND_TOPMOST, 0, 0, 0, 0, SWP_NOMOVE | SWP_NOSIZE | SWP_NOACTIVATE);
    }
}

pub fn is_visible(hwnd: Hwnd) -> bool {
    unsafe { IsWindowVisible(hwnd) != 0 }
}

/// A plain error dialog, for when there is no window to show anything in.
pub fn error_box(text: &str) {
    let wide = |s: &str| s.encode_utf16().chain(std::iter::once(0)).collect::<Vec<u16>>();
    let (text, title) = (wide(text), wide("Paidi"));
    unsafe {
        MessageBoxW(std::ptr::null_mut(), text.as_ptr(), title.as_ptr(), MB_OK | MB_ICONERROR);
    }
}
