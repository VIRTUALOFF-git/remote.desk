// VIRTUALOFF: в программе только русский (по умолчанию) и английский.
#include <iostream>
#include <string>
#include <vector>

#include "system_language.h"

using namespace virtualoff::localization;

int main() {
  int failures = 0;
  auto expect = [&failures](bool condition, const std::string& message) {
    if (!condition) {
      std::cerr << "FAIL: " << message << std::endl;
      ++failures;
    }
  };

  expect(RestrictLanguage(kEnglishLanguage) == kEnglishLanguage, "English stays English");
  expect(RestrictLanguage(kRussianLanguage) == kRussianLanguage, "Russian stays Russian");
  for (int index : {0, 3, 4, 11, kSystemLanguage, -1, 99})
    expect(RestrictLanguage(index) == kRussianLanguage,
           "language " + std::to_string(index) + " becomes Russian");

  expect(LanguageChoice(kRussianLanguage) == 0, "Russian is the first choice");
  expect(LanguageChoice(kEnglishLanguage) == 1, "English is the second choice");
  expect(LanguageChoice(0) == 0, "old Chinese setting shows Russian");
  expect(LanguageFromChoice(0) == kRussianLanguage, "first choice saves Russian");
  expect(LanguageFromChoice(1) == kEnglishLanguage, "second choice saves English");
  expect(LanguageFromChoice(5) == kRussianLanguage, "unknown choice saves Russian");

  expect(MatchPreferredLanguages({}) == kRussianLanguage, "no system language means Russian");
  expect(MatchPreferredLanguages({"zh-CN"}) == kRussianLanguage, "Chinese system means Russian");
  expect(MatchPreferredLanguages({"de-DE", "en-US"}) == kRussianLanguage,
         "other system languages mean Russian");
  expect(MatchPreferredLanguages({"en-US"}) == kEnglishLanguage, "English system means English");
  expect(MatchPreferredLanguages({"ru-RU"}) == kRussianLanguage, "Russian system means Russian");

  if (failures > 0) {
    std::cerr << failures << " failure(s)" << std::endl;
    return 1;
  }
  std::cout << "language policy: ok" << std::endl;
  return 0;
}
