/*
 * Рисование поверх экрана клиента: сообщения в канале управления.
 * Формат — docs/specs/2026-12-15-session-tools.md.
 */

#ifndef _ANNOTATION_MESSAGE_H_
#define _ANNOTATION_MESSAGE_H_

#include <cstddef>
#include <cstdint>
#include <string>
#include <string_view>
#include <vector>

namespace virtualoff {

inline constexpr int kAnnotationVersion = 1;
inline constexpr std::size_t kAnnotationMaxPoints = 256;
inline constexpr int kAnnotationMaxWidth = 16;
inline constexpr int kAnnotationMaxDisplay = 31;

enum class AnnotationOp { hello, stroke, clear };

struct AnnotationPoint {
  float x;  // 0..1 от ширины картинки экрана
  float y;  // 0..1 от высоты
};

struct AnnotationMessage {
  AnnotationOp op = AnnotationOp::hello;
  uint32_t id = 0;
  int display = 0;
  uint32_t color = 0xFF3B30;  // 0xRRGGBB
  int width = 4;
  bool done = false;
  std::vector<AnnotationPoint> points;
};

// Быстрая проверка без разбора JSON: похоже ли сообщение на рисование.
bool LooksLikeAnnotation(std::string_view json);

// Строгий разбор; false — сообщение чужое или испорчено, его надо отбросить.
bool ParseAnnotationMessage(std::string_view json, AnnotationMessage* out);

// Ответ программы клиента браузеру: умеет ли она рисовать.
std::string AnnotationStatusJson(bool supported);

}  // namespace virtualoff

#endif
