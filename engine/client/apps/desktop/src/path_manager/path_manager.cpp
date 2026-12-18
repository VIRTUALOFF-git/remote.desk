#include "path_manager.h"

#include <clocale>
#include <mutex>

#include "one_time_data.h"
#include "platform/path_backend.h"

#ifndef VIRTUALOFF_PORTABLE
#define VIRTUALOFF_PORTABLE 0
#endif

namespace {

#if VIRTUALOFF_PORTABLE
std::filesystem::path GetPortableRootPath() {
  // VIRTUALOFF: переносная сборка — разовая программа по коду. Данные живут
  // во временной папке и удаляются при выходе (см. one_time_data.h).
  std::filesystem::path one_time_dir = virtualoff::OneTimeDataRoot();
  if (!one_time_dir.empty()) return one_time_dir;

  std::filesystem::path executable_dir =
      virtualoff::platform::GetExecutableDirectory();
  if (!executable_dir.empty()) return executable_dir;

  std::error_code error;
  const std::filesystem::path current =
      std::filesystem::current_path(error);
  return error ? std::filesystem::path(".") : current;
}
#endif

}  // namespace

namespace virtualoff {

PathManager::PathManager(const std::string& app_name) : app_name_(app_name) {
#ifdef _WIN32
  // Older Windows versions ignore the UTF-8 manifest. Initialize each static
  // CRT (including the WGC plug-in's) before passing paths to narrow APIs.
  static std::once_flag path_encoding;
  std::call_once(path_encoding, [] { std::setlocale(LC_CTYPE, ".UTF8"); });
#endif
}

std::filesystem::path PathManager::GetConfigPath() {
#if VIRTUALOFF_PORTABLE
  return GetPortableRootPath() / "data";
#else
  return platform::GetConfigPath(app_name_);
#endif
}

std::filesystem::path PathManager::GetCachePath() {
#if VIRTUALOFF_PORTABLE
  return GetPortableRootPath() / "data";
#else
  return platform::GetCachePath(app_name_);
#endif
}

std::filesystem::path PathManager::GetLogPath() {
#if VIRTUALOFF_PORTABLE
  return GetPortableRootPath() / "logs";
#else
  return platform::GetLogPath(app_name_);
#endif
}

bool PathManager::CreateDirectories(const std::filesystem::path& path) {
  std::error_code error;
  const bool created = std::filesystem::create_directories(path, error);
  return !error && (created || std::filesystem::exists(path));
}

}  // namespace virtualoff
