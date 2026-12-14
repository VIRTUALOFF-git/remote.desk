#include "speaker_capturer_factory.h"

#include "speaker_capturer_linux.h"

namespace virtualoff {

SpeakerCapturer* SpeakerCapturerFactory::Create() {
  return new SpeakerCapturerLinux();
}

}  // namespace virtualoff
