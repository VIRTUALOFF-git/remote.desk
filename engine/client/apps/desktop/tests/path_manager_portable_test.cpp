// VIRTUALOFF: переносная сборка — разовая программа. Данные и журналы живут во
// временной папке %TEMP%\virtualoff-once-<случайное> и стираются при выходе.
#include <cstdint>
#include <filesystem>
#include <fstream>
#include <iostream>
#include <string>

#include "one_time_data.h"
#include "path_manager.h"

namespace {

bool Expect(bool condition, const char* message) {
  if (condition) return true;
  std::cerr << "FAIL: " << message << '\n';
  return false;
}

bool ExpectEqual(const char* name, const std::filesystem::path& actual,
                 const std::filesystem::path& expected) {
  if (actual.lexically_normal() == expected.lexically_normal()) {
    return true;
  }

  std::cerr << name << " mismatch\n"
            << "  expected: " << expected.string() << "\n"
            << "  actual:   " << actual.string() << "\n";
  return false;
}

bool ChecksFolderNames(const std::filesystem::path& temp) {
  bool ok = true;
  const std::string name = virtualoff::MakeOneTimeDirName(0x0123456789abcdefULL);
  ok &= Expect(name == "virtualoff-once-0123456789abcdef", "folder name format");
  ok &= Expect(virtualoff::IsOneTimeDataDir(temp / name, temp), "own folder is recognized");
  ok &= Expect(!virtualoff::IsOneTimeDataDir(temp, temp), "temp itself is not ours");
  ok &= Expect(!virtualoff::IsOneTimeDataDir(temp / "virtualoff-once-xyz", temp),
               "wrong suffix is not ours");
  ok &= Expect(!virtualoff::IsOneTimeDataDir(temp / "other" / name, temp),
               "nested folder is not ours");
  ok &= Expect(!virtualoff::IsOneTimeDataDir(temp / name / "..", temp), "dot-dot is not ours");
  ok &= Expect(!virtualoff::IsOneTimeDataDir({}, temp), "empty path is not ours");
  return ok;
}

bool RemovesDataButKeepsLogs(const std::filesystem::path& root) {
  std::filesystem::create_directories(root / "data");
  std::filesystem::create_directories(root / "logs");
  std::ofstream(root / "data" / "config.ini") << "x";
  std::ofstream(root / "logs" / "virtualoff.log") << "x";
  std::string error;
  bool ok = Expect(virtualoff::RemoveOneTimeDataExceptLogs(root, error), "data is removed");
  ok &= Expect(!std::filesystem::exists(root / "data"), "data folder is gone");
  ok &= Expect(std::filesystem::exists(root / "logs" / "virtualoff.log"), "open log is kept");
  ok &= Expect(!virtualoff::RemoveOneTimeDataExceptLogs(root / "logs", error),
               "a foreign folder is never removed");
  std::error_code ignored;
  std::filesystem::remove_all(root, ignored);
  return ok;
}

}  // namespace

int main() {
  const std::filesystem::path temp = std::filesystem::temp_directory_path();
  const std::filesystem::path root = virtualoff::OneTimeDataRoot();

  bool ok = true;
  ok &= ChecksFolderNames(temp);
  ok &= Expect(virtualoff::IsOneTimeDataDir(root, temp), "data root is a one-time temp folder");
  ok &= ExpectEqual("stable root", virtualoff::OneTimeDataRoot(), root);

  virtualoff::PathManager path_manager("Virtualoff");
  ok &= ExpectEqual("config path", path_manager.GetConfigPath(), root / "data");
  ok &= ExpectEqual("cache path", path_manager.GetCachePath(), root / "data");
  ok &= ExpectEqual("log path", path_manager.GetLogPath(), root / "logs");

  ok &= RemovesDataButKeepsLogs(root);
  if (!ok) return 1;
  std::cout << "path_manager_portable_test: ok\n";
  return 0;
}
