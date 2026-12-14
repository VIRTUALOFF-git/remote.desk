#include <mutex>

#include "captured_cursor_state.h"
#include "path_manager.h"
#include "rd_log.h"
#include "screen_capturer_wgc.h"
#include "wgc_plugin_api.h"

namespace {

void InitializePluginLogger() {
  static std::once_flag once;
  std::call_once(once, []() {
    virtualoff::PathManager path_manager("Virtualoff");
    virtualoff::InitLogger(path_manager.GetLogPath(), "virtualoff-wgc");
  });
}

}  // namespace

extern "C" {

virtualoff::ScreenCapturer* VirtualoffCreateWgcCapturer() {
  return VirtualoffCreateWgcCapturerWithFrameRate(nullptr, nullptr);
}

virtualoff::ScreenCapturer* VirtualoffCreateWgcCapturerWithFrameRate(
    VirtualoffWgcReadFrameRate read_rate, const void* context) {
  InitializePluginLogger();
  return new virtualoff::ScreenCapturerWgc(read_rate, context);
}

void VirtualoffDestroyWgcCapturer(virtualoff::ScreenCapturer* capturer) {
  delete capturer;
}

int VirtualoffSetWgcCursorCapture(virtualoff::ScreenCapturer* capturer, bool enabled) {
  return static_cast<virtualoff::ScreenCapturerWgc*>(capturer)->SetCursorCapture(enabled);
}

void VirtualoffSetWgcPointerRefresh(virtualoff::ScreenCapturer* capturer, bool enabled) {
  static_cast<virtualoff::ScreenCapturerWgc*>(capturer)->SetPointerRefresh(enabled);
}

bool VirtualoffWgcFrameIsRepeat() {
  return virtualoff::current_capture_frame.repeated;
}

bool VirtualoffWgcFrameCapturesCursor() {
  return virtualoff::current_capture_frame.cursor_embedded;
}
}
