#include "screen_capturer_factory.h"

#include "screen_capturer_sck.h"

namespace virtualoff {

ScreenCapturer* ScreenCapturerFactory::Create() {
  return new ScreenCapturerSck();
}

}  // namespace virtualoff
