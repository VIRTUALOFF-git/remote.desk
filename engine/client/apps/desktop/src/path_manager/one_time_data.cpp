#include "one_time_data.h"

#include <chrono>
#include <cstdio>
#include <cstdlib>
#include <random>
#include <system_error>

#ifdef _WIN32
#ifndef NOMINMAX
#define NOMINMAX
#endif
#include <windows.h>
#else
#include <unistd.h>
#endif

namespace virtualoff {
namespace {

constexpr std::size_t kRandomHexDigits = 16;
constexpr char kLogsDirName[] = "logs";

// Путь без хвостового разделителя и без «.»/«..», чтобы сравнивать папки.
std::filesystem::path Normal(const std::filesystem::path& path) {
  return (path.lexically_normal() / "x").parent_path();
}

bool IsHexDigit(unsigned long c) {
  return (c >= '0' && c <= '9') || (c >= 'a' && c <= 'f');
}

std::filesystem::path ReadInheritedDir() {
#ifdef _WIN32
  constexpr DWORD kCapacity = MAX_PATH * 2;
  wchar_t buffer[kCapacity] = {};
  const DWORD length = GetEnvironmentVariableW(L"VIRTUALOFF_ONCE_DIR", buffer, kCapacity);
  if (length == 0 || length >= kCapacity) return {};
  return std::filesystem::path(std::wstring(buffer, length));
#else
  const char* value = std::getenv(kOneTimeDirEnv);
  return value ? std::filesystem::path(value) : std::filesystem::path{};
#endif
}

void PublishDir(const std::filesystem::path& dir) {
#ifdef _WIN32
  SetEnvironmentVariableW(L"VIRTUALOFF_ONCE_DIR", dir.wstring().c_str());
#else
  setenv(kOneTimeDirEnv, dir.c_str(), 1);
#endif
}

std::uint64_t RandomValue() {
  try {
    std::random_device device;
    return (static_cast<std::uint64_t>(device()) << 32) ^ device();
  } catch (...) {
    // Запасной вариант: имя должно лишь не совпасть с соседними запусками.
    const auto now = std::chrono::steady_clock::now().time_since_epoch().count();
#ifdef _WIN32
    const auto pid = static_cast<std::uint64_t>(GetCurrentProcessId());
#else
    const auto pid = static_cast<std::uint64_t>(getpid());
#endif
    return static_cast<std::uint64_t>(now) ^ (pid << 40);
  }
}

std::filesystem::path TempRoot() {
  std::error_code error;
  const auto temp = std::filesystem::temp_directory_path(error);
  return error ? std::filesystem::path{} : temp;
}

std::filesystem::path ResolveOneTimeDataRoot() {
  const auto temp = TempRoot();
  if (temp.empty()) return {};
  const auto inherited = ReadInheritedDir();
  if (!inherited.empty() && IsOneTimeDataDir(inherited, temp)) return Normal(inherited);
  const auto dir = Normal(temp) / MakeOneTimeDirName(RandomValue());
  PublishDir(dir);
  return dir;
}

}  // namespace

std::string MakeOneTimeDirName(std::uint64_t random) {
  char hex[kRandomHexDigits + 1] = {};
  std::snprintf(hex, sizeof(hex), "%016llx", static_cast<unsigned long long>(random));
  return std::string(kOneTimeDirPrefix) + hex;
}

bool IsOneTimeDataDir(const std::filesystem::path& dir,
                      const std::filesystem::path& temp_root) {
  if (dir.empty() || temp_root.empty()) return false;
  const auto normal = Normal(dir);
  if (normal.parent_path() != Normal(temp_root)) return false;
  // Сравниваем «родные» строки пути: у чужой папки имя может быть не в ASCII.
  const auto name = normal.filename().native();
  const auto prefix = std::filesystem::path(kOneTimeDirPrefix).native();
  if (name.size() != prefix.size() + kRandomHexDigits ||
      name.compare(0, prefix.size(), prefix) != 0) {
    return false;
  }
  for (std::size_t i = prefix.size(); i < name.size(); ++i) {
    if (!IsHexDigit(static_cast<unsigned long>(name[i]))) return false;
  }
  return true;
}

std::filesystem::path OneTimeDataRoot() {
  static const std::filesystem::path root = ResolveOneTimeDataRoot();
  return root;
}

bool RemoveOneTimeDataExceptLogs(const std::filesystem::path& dir, std::string& error) {
  error.clear();
  if (!IsOneTimeDataDir(dir, TempRoot())) {
    error = "not a one-time data folder";
    return false;
  }
  std::error_code code;
  if (!std::filesystem::exists(dir, code)) return !code;
  std::filesystem::directory_iterator it(dir, code);
  if (code) {
    error = code.message();
    return false;
  }
  bool ok = true;
  const std::filesystem::directory_iterator end{};
  for (; it != end; it.increment(code)) {
    if (it->path().filename() == kLogsDirName) continue;
    std::error_code removal;
    std::filesystem::remove_all(it->path(), removal);
    if (removal) {
      ok = false;
      error = removal.message();
    }
  }
  if (code) {
    error = code.message();
    return false;
  }
  return ok;
}

bool ScheduleOneTimeDataRemoval(const std::filesystem::path& dir, std::string& error) {
  error.clear();
  const auto temp = TempRoot();
  if (!IsOneTimeDataDir(dir, temp)) {
    error = "not a one-time data folder";
    return false;
  }
#ifdef _WIN32
  wchar_t system_dir[MAX_PATH] = {};
  const UINT length = GetSystemDirectoryW(system_dir, MAX_PATH);
  if (length == 0 || length >= MAX_PATH) {
    error = "GetSystemDirectoryW failed: " + std::to_string(GetLastError());
    return false;
  }
  const std::wstring system(system_dir, length);
  // /s: cmd снимает только внешние кавычки, остальное идёт как есть. Пауза
  // через ping (полный путь, без поиска по PATH) — чтобы программа успела
  // выйти и закрыть файл журнала. Путь проверен IsOneTimeDataDir.
  std::wstring command = L"\"" + system + L"\\cmd.exe\" /d /s /c \"\"" + system +
      L"\\PING.EXE\" -n 4 127.0.0.1 >nul & rmdir /s /q \"" + Normal(dir).wstring() + L"\"\"";
  const std::wstring working_dir = Normal(temp).wstring();
  STARTUPINFOW startup{};
  startup.cb = sizeof(startup);
  PROCESS_INFORMATION process{};
  const DWORD flags = CREATE_NO_WINDOW | CREATE_NEW_PROCESS_GROUP;
  // Если программу запустили в задании Windows, уборщик должен его пережить.
  BOOL started = CreateProcessW(nullptr, command.data(), nullptr, nullptr, FALSE,
                                flags | CREATE_BREAKAWAY_FROM_JOB, nullptr,
                                working_dir.c_str(), &startup, &process);
  if (!started) {
    started = CreateProcessW(nullptr, command.data(), nullptr, nullptr, FALSE, flags,
                             nullptr, working_dir.c_str(), &startup, &process);
  }
  if (!started) {
    error = "CreateProcessW failed: " + std::to_string(GetLastError());
    return false;
  }
  CloseHandle(process.hThread);
  CloseHandle(process.hProcess);
  return true;
#else
  std::error_code code;
  std::filesystem::remove_all(dir, code);
  if (code) error = code.message();
  return !code;
#endif
}

}  // namespace virtualoff
