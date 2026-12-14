/*
 * @Author: DI JUNKUN
 * @Date: 2026-03-20
 * Copyright (c) 2026 by DI JUNKUN, All Rights Reserved.
 */

#ifndef _WGC_PLUGIN_API_H_
#define _WGC_PLUGIN_API_H_

#include "screen_capturer.h"

namespace virtualoff {
class ScreenCapturer;
}

#if defined(_WIN32) && defined(VIRTUALOFF_WGC_PLUGIN_BUILD)
#define VIRTUALOFF_WGC_PLUGIN_API __declspec(dllexport)
#else
#define VIRTUALOFF_WGC_PLUGIN_API
#endif

extern "C" {
using VirtualoffWgcReadFrameRate = int (*)(const void* context);
VIRTUALOFF_WGC_PLUGIN_API virtualoff::ScreenCapturer*
VirtualoffCreateWgcCapturer();
VIRTUALOFF_WGC_PLUGIN_API void VirtualoffDestroyWgcCapturer(
    virtualoff::ScreenCapturer* capturer);
// Optional extensions; they do not change ScreenCapturer's virtual ABI.
VIRTUALOFF_WGC_PLUGIN_API virtualoff::ScreenCapturer*
VirtualoffCreateWgcCapturerWithFrameRate(VirtualoffWgcReadFrameRate read_rate,
                                        const void* context);
VIRTUALOFF_WGC_PLUGIN_API int VirtualoffSetWgcCursorCapture(
    virtualoff::ScreenCapturer* capturer, bool enabled);
VIRTUALOFF_WGC_PLUGIN_API bool VirtualoffWgcFrameCapturesCursor();
VIRTUALOFF_WGC_PLUGIN_API bool VirtualoffWgcFrameIsRepeat();
VIRTUALOFF_WGC_PLUGIN_API void VirtualoffSetWgcPointerRefresh(
    virtualoff::ScreenCapturer* capturer, bool enabled);
}

#endif
