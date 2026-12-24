// VIRTUALOFF: плашка «Идёт подключение» поверх всех окон в сеансе пользователя.

#ifndef _SESSION_NOTICE_WINDOW_H_
#define _SESSION_NOTICE_WINDOW_H_

#include <functional>
#include <memory>

#include "runtime/session_notice.h"

namespace virtualoff {

class SessionNoticeWindow {
 public:
  // Вызываются в потоке интерфейса по нажатию кнопок.
  struct Actions {
    std::function<void()> toggle, ask, cancel, confirm;
  };

  explicit SessionNoticeWindow(Actions actions);
  ~SessionNoticeWindow();
  SessionNoticeWindow(const SessionNoticeWindow&) = delete;
  SessionNoticeWindow& operator=(const SessionNoticeWindow&) = delete;

  // Показывает, обновляет или убирает плашку (Phase::hidden).
  void Sync(const session_notice::View& view, bool english);

 private:
  struct Impl;
  std::unique_ptr<Impl> impl_;
};

}  // namespace virtualoff

#endif
