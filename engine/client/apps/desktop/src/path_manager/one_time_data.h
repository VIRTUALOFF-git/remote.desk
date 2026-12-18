// VIRTUALOFF: папка данных разовой программы (переносная сборка).
// Настройки, ключи и журналы живут во временной папке
// %TEMP%\virtualoff-once-<случайное>, которая удаляется при выходе программы.
// См. docs/specs/2026-12-17-one-time-program.md.

#ifndef _ONE_TIME_DATA_H_
#define _ONE_TIME_DATA_H_

#include <cstdint>
#include <filesystem>
#include <string>

namespace virtualoff {

inline constexpr char kOneTimeDirPrefix[] = "virtualoff-once-";
// Через эту переменную окружения папку получают дочерние процессы программы
// (например, перезапуск после сбоя), чтобы ID и настройки не менялись.
inline constexpr char kOneTimeDirEnv[] = "VIRTUALOFF_ONCE_DIR";

// Имя папки: префикс и 16 шестнадцатеричных знаков случайного числа.
std::string MakeOneTimeDirName(std::uint64_t random);

// true — это ровно наша папка: лежит прямо во временной папке и названа
// MakeOneTimeDirName. Защищает от удаления чужого каталога.
bool IsOneTimeDataDir(const std::filesystem::path& dir,
                      const std::filesystem::path& temp_root);

// Папка данных этого запуска; одна и та же на всё время работы процесса.
// Пустой путь — временная папка Windows недоступна.
std::filesystem::path OneTimeDataRoot();

// Удаляет всё содержимое, кроме папки журналов (файл журнала ещё открыт).
// Ошибки — в error, исключений нет.
bool RemoveOneTimeDataExceptLogs(const std::filesystem::path& dir, std::string& error);

// Запускает отдельный скрытый процесс, который через несколько секунд после
// выхода программы удаляет папку целиком (вместе с журналами).
bool ScheduleOneTimeDataRemoval(const std::filesystem::path& dir, std::string& error);

}  // namespace virtualoff

#endif
