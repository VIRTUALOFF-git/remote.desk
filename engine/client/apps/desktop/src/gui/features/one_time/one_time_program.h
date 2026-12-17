// VIRTUALOFF: окно «Помощь VIRTUAL OFFICE» разовой программы (переносная
// сборка, Windows). Заменяет обычное главное окно: клиент вводит код от
// инженера, программа отправляет его в сервис вместе со своим ID и именем ПК.

#ifndef _ONE_TIME_PROGRAM_H_
#define _ONE_TIME_PROGRAM_H_

#include <functional>
#include <memory>
#include <string_view>

#include "network/https_proxy.h"

namespace virtualoff {

class OneTimeProgram {
 public:
  struct Hooks {
    std::function<void()> close;            // Окно закрыли — выйти из программы.
    std::function<HttpProxyRoute()> proxy;  // Текущие настройки прокси программы.
  };

  explicit OneTimeProgram(Hooks hooks);
  ~OneTimeProgram();
  OneTimeProgram(const OneTimeProgram&) = delete;
  OneTimeProgram& operator=(const OneTimeProgram&) = delete;

  // Показать окно и вывести его на передний план (запуск, значок в трее).
  void Show();
  // Каждый такт интерфейса. engine_id — свой ID ядра; пусто, пока программа
  // не вошла на сервер соединения.
  void Tick(std::string_view engine_id);

 private:
  struct Impl;
  std::unique_ptr<Impl> impl_;
};

}  // namespace virtualoff

#endif
