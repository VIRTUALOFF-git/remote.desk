#include "annotation_message.h"

#include <cmath>

#include <nlohmann/json.hpp>

namespace virtualoff {
namespace {

using json = nlohmann::json;

bool ParseColor(const json& value, uint32_t* color) {
  if (!value.is_string()) return false;
  const auto& text = value.get_ref<const std::string&>();
  if (text.size() != 7 || text[0] != '#') return false;
  uint32_t result = 0;
  for (std::size_t i = 1; i < text.size(); ++i) {
    const char c = text[i];
    int digit = -1;
    if (c >= '0' && c <= '9') digit = c - '0';
    else if (c >= 'a' && c <= 'f') digit = c - 'a' + 10;
    else if (c >= 'A' && c <= 'F') digit = c - 'A' + 10;
    if (digit < 0) return false;
    result = (result << 4) | static_cast<uint32_t>(digit);
  }
  *color = result;
  return true;
}

bool ParseUnit(const json& value, float* out) {
  if (!value.is_number()) return false;
  const double number = value.get<double>();
  if (!std::isfinite(number) || number < 0.0 || number > 1.0) return false;
  *out = static_cast<float>(number);
  return true;
}

bool ParseInt(const json& object, const char* key, int min, int max, int* out) {
  const auto found = object.find(key);
  if (found == object.end() || !found->is_number_integer()) return false;
  const auto value = found->get<int64_t>();
  if (value < min || value > max) return false;
  *out = static_cast<int>(value);
  return true;
}

bool ParseStroke(const json& object, AnnotationMessage* out) {
  int id = 0;
  if (!ParseInt(object, "id", 0, 1 << 30, &id) ||
      !ParseInt(object, "display", 0, kAnnotationMaxDisplay, &out->display) ||
      !ParseInt(object, "width", 1, kAnnotationMaxWidth, &out->width))
    return false;
  out->id = static_cast<uint32_t>(id);
  const auto color = object.find("color");
  if (color == object.end() || !ParseColor(*color, &out->color)) return false;
  const auto done = object.find("done");
  out->done = done != object.end() && done->is_boolean() && done->get<bool>();
  const auto points = object.find("points");
  if (points == object.end() || !points->is_array() || points->empty() ||
      points->size() > kAnnotationMaxPoints)
    return false;
  out->points.reserve(points->size());
  for (const auto& point : *points) {
    AnnotationPoint parsed{};
    if (!point.is_array() || point.size() != 2 || !ParseUnit(point[0], &parsed.x) ||
        !ParseUnit(point[1], &parsed.y))
      return false;
    out->points.push_back(parsed);
  }
  return true;
}

}  // namespace

bool LooksLikeAnnotation(std::string_view json_text) {
  return json_text.find("\"annotation\"") != std::string_view::npos;
}

bool ParseAnnotationMessage(std::string_view json_text, AnnotationMessage* out) {
  if (out == nullptr) return false;
  const auto object = json::parse(json_text, nullptr, false);
  if (object.is_discarded() || !object.is_object()) return false;
  if (object.value("type", json{}) != "annotation" ||
      object.value("version", json{}) != kAnnotationVersion)
    return false;
  const auto op = object.value("op", json{});
  AnnotationMessage parsed;
  if (op == "hello") {
    parsed.op = AnnotationOp::hello;
  } else if (op == "clear") {
    parsed.op = AnnotationOp::clear;
  } else if (op == "stroke") {
    parsed.op = AnnotationOp::stroke;
    if (!ParseStroke(object, &parsed)) return false;
  } else {
    return false;
  }
  *out = std::move(parsed);
  return true;
}

std::string AnnotationStatusJson(bool supported) {
  // nlohmann::json сортирует ключи: ответ всегда одинаковый.
  return json{{"type", "annotation_status"}, {"version", kAnnotationVersion},
              {"supported", supported}}
      .dump();
}

}  // namespace virtualoff
