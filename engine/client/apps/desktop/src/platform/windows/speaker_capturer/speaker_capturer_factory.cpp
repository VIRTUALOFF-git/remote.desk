#include "speaker_capturer_factory.h"

#include "speaker_capturer_wasapi.h"

namespace virtualoff {

SpeakerCapturer* SpeakerCapturerFactory::Create() {
  return new SpeakerCapturerWasapi();
}

}  // namespace virtualoff
