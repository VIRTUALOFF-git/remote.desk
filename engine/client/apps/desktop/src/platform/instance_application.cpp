// VIRTUALOFF: имя программы для запрета второго запуска — в одном месте.
// Разовая программа (переносная сборка) не должна упираться в уже запущенную
// установленную: у них разные имена, а две копии одной и той же — по-прежнему нельзя.
#include "platform/single_instance.h"

namespace virtualoff::platform {

std::string DefaultInstanceApplication() {
#if VIRTUALOFF_PORTABLE
  return "VirtualoffOnce";
#else
  return "Virtualoff";
#endif
}

}  // namespace virtualoff::platform
