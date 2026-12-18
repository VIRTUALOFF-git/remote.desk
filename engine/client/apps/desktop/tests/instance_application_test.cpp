// VIRTUALOFF: разовая программа (переносная сборка) и установленная программа
// не мешают друг другу запуститься; две копии одной и той же — по-прежнему нельзя.
// Собирается дважды: с VIRTUALOFF_PORTABLE=1 и без.
#include <iostream>
#include <string>

#include "platform/single_instance.h"

namespace {

using virtualoff::platform::DefaultInstanceApplication;
using virtualoff::platform::InstanceResult;
using virtualoff::platform::InstanceRole;
using virtualoff::platform::SingleInstanceGuard;

bool Expect(bool condition, const char* message) {
  if (condition) return true;
  std::cerr << "FAIL: " << message << '\n';
  return false;
}

InstanceResult Acquire(SingleInstanceGuard& guard) {
  std::string error;
  const auto result = guard.TryAcquire(InstanceRole::kClient, error);
  if (result == InstanceResult::kError) std::cerr << "error: " << error << '\n';
  return result;
}

}  // namespace

int main() {
  bool ok = true;
  const std::string name = DefaultInstanceApplication();
  ok &= Expect(virtualoff::platform::ValidInstanceApplication(name), "default name is valid");
#if VIRTUALOFF_PORTABLE
  ok &= Expect(name == "VirtualoffOnce", "one-time program has its own name");
  // Установленная программа уже запущена у этого пользователя.
  SingleInstanceGuard installed("Virtualoff");
  ok &= Expect(Acquire(installed) == InstanceResult::kAcquired, "installed program lease");
  SingleInstanceGuard once;
  ok &= Expect(Acquire(once) == InstanceResult::kAcquired,
               "one-time program starts beside the installed one");
  SingleInstanceGuard second_once;
  ok &= Expect(Acquire(second_once) == InstanceResult::kAlreadyRunning,
               "second copy of the one-time program is refused");
#else
  ok &= Expect(name == "Virtualoff", "installed program keeps its name");
  SingleInstanceGuard first;
  ok &= Expect(Acquire(first) == InstanceResult::kAcquired, "installed program lease");
  SingleInstanceGuard second;
  ok &= Expect(Acquire(second) == InstanceResult::kAlreadyRunning,
               "second copy of the installed program is refused");
#endif
  std::cout << (ok ? "instance_application_test: ok" : "instance_application_test: FAIL")
            << '\n';
  return ok ? 0 : 1;
}
