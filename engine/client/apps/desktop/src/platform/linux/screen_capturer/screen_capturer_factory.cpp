#include "screen_capturer_factory.h"

#include "screen_capturer_linux.h"

namespace virtualoff {

ScreenCapturer* ScreenCapturerFactory::Create() {
  return new ScreenCapturerLinux();
}

}  // namespace virtualoff
