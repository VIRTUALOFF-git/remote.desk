#include "screen_capturer_factory.h"

#include "screen_capturer_win.h"

namespace virtualoff {

ScreenCapturer* ScreenCapturerFactory::Create() {
  return new ScreenCapturerWin();
}

}  // namespace virtualoff
