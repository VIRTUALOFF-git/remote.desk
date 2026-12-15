// Пометки инженера поверх экрана клиента (кнопка «Рисовать» в окне сеанса).

#include "runtime/gui_runtime.h"

#include <chrono>

namespace virtualoff {

bool GuiRuntime::HandleAnnotation(const std::string& remote_id,
                                  const AnnotationMessage& message) {
  // Служба Windows работает от SYSTEM и не видит рабочий стол пользователя.
  if (unattended_host_) return false;
  std::lock_guard lock(annotation_mutex_);
  // Окно может не создаться (например, рабочий стол заблокирован) — пробуем снова, но не чаще раза в 10 с.
  constexpr auto kRetry = std::chrono::seconds(10);
  const auto now = std::chrono::steady_clock::now();
  if (!annotation_overlay_ && (!annotation_overlay_tried_ || now - annotation_overlay_attempt_ >= kRetry)) {
    annotation_overlay_tried_ = true;
    annotation_overlay_attempt_ = now;
    annotation_overlay_ = AnnotationOverlay::Create();
  }
  if (!annotation_overlay_) return false;
  switch (message.op) {
    case AnnotationOp::hello:
      break;
    case AnnotationOp::clear:
      annotation_authors_.clear();  // стираются пометки всех инженеров
      annotation_overlay_->Clear();
      break;
    case AnnotationOp::stroke: {
      const auto displays = devices_.display_info_list();
      if (message.display < 0 || static_cast<size_t>(message.display) >= displays.size()) break;
      const auto& display = displays[message.display];
      if (display.width <= 0 || display.height <= 0) break;
      annotation_authors_.insert(remote_id);
      annotation_overlay_->AddStroke(
          message, AnnotationScreenRect{display.left, display.top, display.width, display.height});
      break;
    }
  }
  return true;
}

void GuiRuntime::ForgetAnnotations(const std::string& remote_id) {
  std::lock_guard lock(annotation_mutex_);
  // Пометки не остаются на экране клиента после ухода инженера.
  if (annotation_authors_.erase(remote_id) > 0 && annotation_overlay_)
    annotation_overlay_->Clear();
}

}  // namespace virtualoff
