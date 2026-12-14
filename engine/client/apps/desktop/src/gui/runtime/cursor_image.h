#ifndef VIRTUALOFF_GUI_CURSOR_IMAGE_H_
#define VIRTUALOFF_GUI_CURSOR_IMAGE_H_

#include <string>

#include <remote_action.h>

#include <remote_cursor_bitmap.h>

namespace virtualoff {

uint64_t CursorImageId(const CapturedCursorImage& image);
std::string EncodeCursorImage(const CapturedCursorImage& image, uint64_t id);

}  // namespace virtualoff

#endif
