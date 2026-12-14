#ifndef VIRTUALOFF_PLATFORM_CLIPBOARD_BACKEND_H_
#define VIRTUALOFF_PLATFORM_CLIPBOARD_BACKEND_H_

namespace virtualoff::platform {

bool ClipboardMonitoring();
void HandleClipboardChange();
void RunClipboardMonitor(int check_interval_ms);
void WakeClipboardMonitor();

}  // namespace virtualoff::platform

#endif  // VIRTUALOFF_PLATFORM_CLIPBOARD_BACKEND_H_
