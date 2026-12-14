/*
 * @Author: DI JUNKUN
 * @Date: 2026-04-21
 * Copyright (c) 2026 by DI JUNKUN, All Rights Reserved.
 */

#ifndef _SESSION_HELPER_SHARED_H_
#define _SESSION_HELPER_SHARED_H_

#include <Windows.h>

#include <cstdint>
#include <string>

#include "secure_desktop_cursor_state.h"

namespace virtualoff {

inline constexpr wchar_t kVirtualoffSessionHelperPipePrefix[] =
    L"\\\\.\\pipe\\VirtualoffSessionHelper-";
inline constexpr wchar_t kVirtualoffSecureInputHelperPipePrefix[] =
    L"\\\\.\\pipe\\VirtualoffSecureInputHelper-";
inline constexpr char kVirtualoffSessionHelperStatusCommand[] = "status";
inline constexpr char kVirtualoffSecureInputKeyboardCommandPrefix[] =
    "keyboard:";
inline constexpr char kVirtualoffSecureInputMouseCommandPrefix[] = "mouse:";
inline constexpr char kVirtualoffRelativeMouseCommandPrefix[] = "relative-mouse:";
// Local IPC flags following legacy mouse flags 0..8. Older helpers reject these
// instead of interpreting a high-resolution delta as a number of notches.
inline constexpr int kServicePreciseWheelVertical = 9;
inline constexpr int kServicePreciseWheelHorizontal = 10;
// IPC 9/10 predate side buttons. Keep them distinct from the wire enum.
inline constexpr int kServiceBackDown = 11;
inline constexpr int kServiceBackUp = 12;
inline constexpr int kServiceForwardDown = 13;
inline constexpr int kServiceForwardUp = 14;
inline constexpr char kVirtualoffSecureInputCaptureCommandPrefix[] = "capture:";
inline constexpr char kVirtualoffSecureInputCaptureStartCommandPrefix[] =
    "capture-start:";
inline constexpr char kVirtualoffSecureInputCaptureStopCommand[] =
    "capture-stop";
inline constexpr DWORD kVirtualoffSecureInputPipeBufferBytes = 16 * 1024 * 1024;
inline constexpr wchar_t kVirtualoffSecureDesktopFrameMappingPrefix[] =
    L"Global\\VirtualoffSecureDesktopFrame-";
inline constexpr wchar_t kVirtualoffSecureDesktopFrameReadyEventPrefix[] =
    L"Global\\VirtualoffSecureDesktopFrameReady-";
inline constexpr uint32_t kVirtualoffSecureDesktopFrameMagic = 0x50444358;
// Version 3 distinguishes embedded, hidden and unavailable cursor states.
// The GUI and local session helper must be deployed together.
inline constexpr uint32_t kVirtualoffSecureDesktopFrameVersion = 3;

#pragma pack(push, 1)
struct VirtualoffSecureDesktopFrameHeader {
  uint32_t magic;
  uint32_t version;
  int32_t left;
  int32_t top;
  uint32_t width;
  uint32_t height;
  uint32_t payload_size;
  SecureDesktopCursorSnapshot cursor;
};

struct VirtualoffSecureDesktopSharedFrameHeader {
  uint32_t magic;
  uint32_t version;
  volatile uint32_t writing;
  uint32_t sequence;
  int32_t left;
  int32_t top;
  uint32_t width;
  uint32_t height;
  uint32_t payload_size;
  uint32_t buffer_size;
  SecureDesktopCursorSnapshot cursor;
};
#pragma pack(pop)

inline std::wstring GetVirtualoffSessionHelperPipeName(DWORD session_id) {
  return std::wstring(kVirtualoffSessionHelperPipePrefix) +
         std::to_wstring(session_id);
}

inline std::wstring GetVirtualoffSecureInputHelperPipeName(DWORD session_id) {
  return std::wstring(kVirtualoffSecureInputHelperPipePrefix) +
         std::to_wstring(session_id);
}

inline std::wstring GetVirtualoffSecureDesktopFrameMappingName(
    DWORD session_id) {
  return std::wstring(kVirtualoffSecureDesktopFrameMappingPrefix) +
         std::to_wstring(session_id);
}

inline std::wstring GetVirtualoffSecureDesktopFrameReadyEventName(
    DWORD session_id) {
  return std::wstring(kVirtualoffSecureDesktopFrameReadyEventPrefix) +
         std::to_wstring(session_id);
}

}  // namespace virtualoff

#endif
