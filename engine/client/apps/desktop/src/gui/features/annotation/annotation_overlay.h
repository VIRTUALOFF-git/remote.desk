/*
 * Пометки инженера поверх экрана клиента (кнопка «Рисовать» в окне сеанса).
 * Прозрачное окно поверх монитора: клики проходят сквозь него, линии видят
 * и клиент, и инженер (окно попадает в захват экрана).
 */

#ifndef _ANNOTATION_OVERLAY_H_
#define _ANNOTATION_OVERLAY_H_

#include <memory>

#include "annotation_message.h"

namespace virtualoff {

// Прямоугольник монитора в координатах рабочего стола (физические пиксели).
struct AnnotationScreenRect {
  int left = 0;
  int top = 0;
  int width = 0;
  int height = 0;
};

class AnnotationOverlay {
 public:
  // nullptr — на этой системе рисовать поверх экрана не умеем (пока только Windows).
  static std::unique_ptr<AnnotationOverlay> Create();

  virtual ~AnnotationOverlay() = default;
  // Добавить точки линии; при смене монитора старые пометки стираются.
  virtual void AddStroke(const AnnotationMessage& stroke, const AnnotationScreenRect& screen) = 0;
  // Стереть всё и спрятать окно.
  virtual void Clear() = 0;
};

}  // namespace virtualoff

#endif
