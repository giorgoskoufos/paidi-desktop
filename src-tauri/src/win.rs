//! The bits of Win32 the shell needs that Tauri does not cover the way we
//! want: moving a window in one call, staying above the taskbar,
//! the primary screen's work area, and the cursor position.

use std::mem::{size_of, zeroed};
use windows_sys::Win32::{
    Foundation::{HWND, POINT},
    Graphics::Gdi::{GetMonitorInfoW, MonitorFromPoint, MONITORINFO, MONITOR_DEFAULTTOPRIMARY},
    UI::HiDpi::{GetDpiForMonitor, MDT_EFFECTIVE_DPI},
    UI::WindowsAndMessaging::{
        GetCursorPos, IsWindowVisible, MessageBoxW, SetWindowPos, MB_ICONERROR, MB_OK, HWND_TOPMOST, SWP_NOACTIVATE, SWP_NOMOVE,
        SWP_NOOWNERZORDER, SWP_NOSIZE, SWP_NOZORDER,
    },
};

pub type Hwnd = HWND;

/// The primary screen. `ox`, `oy` (its top-left corner) are physical pixels;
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

pub fn primary() -> Geometry {
    unsafe {
        let mon = MonitorFromPoint(POINT { x: 0, y: 0 }, MONITOR_DEFAULTTOPRIMARY);
        let mut mi: MONITORINFO = zeroed();
        mi.cbSize = size_of::<MONITORINFO>() as u32;
        GetMonitorInfoW(mon, &mut mi);
        let (mut dx, mut dy) = (96u32, 96u32);
        if GetDpiForMonitor(mon, MDT_EFFECTIVE_DPI, &mut dx, &mut dy) != 0 {
            dx = 96;
        }
        let sf = dx as f64 / 96.0;
        let r = mi.rcMonitor;
        let w = mi.rcWork;
        Geometry {
            ox: r.left,
            oy: r.top,
            sf,
            width: (r.right - r.left) as f64 / sf,
            height: (r.bottom - r.top) as f64 / sf,
            floor: (w.bottom - r.top) as f64 / sf,
        }
    }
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
