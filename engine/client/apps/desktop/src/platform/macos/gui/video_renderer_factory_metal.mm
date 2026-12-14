#include "platform/video_renderer.h"

#include <memory>

#include "platform/macos/gui/metal_video_renderer.h"

namespace virtualoff {

std::unique_ptr<VideoRenderer> CreateVideoRenderer() {
  return std::make_unique<MacMetalVideoRenderer>();
}

}  // namespace virtualoff
