// VIRTUALOFF: tests for the registration network allowlist.
#include "registration_policy.h"

#include <iostream>
#include <stdexcept>
#include <string>

int main() {
  int failures = 0;
  auto expect = [&failures](bool condition, const std::string& message) {
    if (!condition) {
      std::cerr << "FAIL: " << message << std::endl;
      ++failures;
    }
  };
  auto throws = [](const std::string& spec) {
    try {
      RegistrationPolicy::Parse(spec);
    } catch (const std::invalid_argument&) {
      return true;
    }
    return false;
  };

  const auto open = RegistrationPolicy::Parse("");
  expect(open.IsOpen(), "empty list keeps registration open");
  expect(open.Allows("203.0.113.5"), "open policy allows any address");
  expect(open.Allows("unknown"), "open policy allows unknown source");

  const auto office =
      RegistrationPolicy::Parse(" 10.0.0.0/8 , 192.168.1.0/24,fd00::/8 ");
  expect(!office.IsOpen(), "non-empty list closes registration");
  expect(office.Allows("10.3.0.20"), "address inside /8 is allowed");
  expect(office.Allows("192.168.1.255"), "last address of /24 is allowed");
  expect(!office.Allows("192.168.2.1"), "neighbouring /24 is rejected");
  expect(!office.Allows("203.0.113.5"), "public address is rejected");
  expect(!office.Allows("11.0.0.1"), "address just outside /8 is rejected");
  expect(office.Allows("fd12:3456::1"), "IPv6 inside fd00::/8 is allowed");
  expect(!office.Allows("2001:db8::1"), "public IPv6 is rejected");
  expect(office.Allows("::ffff:10.1.2.3"), "IPv4-mapped IPv6 is matched as IPv4");
  expect(!office.Allows("unknown"), "unparsable source is rejected");
  expect(!office.Allows(""), "empty source is rejected");

  const auto single = RegistrationPolicy::Parse("198.51.100.7");
  expect(single.Allows("198.51.100.7"), "bare address means exactly that host");
  expect(!single.Allows("198.51.100.8"), "bare address rejects other hosts");

  const auto any = RegistrationPolicy::Parse("0.0.0.0/0");
  expect(any.Allows("203.0.113.5"), "/0 allows every IPv4 address");
  expect(!any.Allows("2001:db8::1"), "IPv4 /0 does not allow IPv6");

  expect(throws("10.0.0.0/33"), "IPv4 prefix above 32 is rejected");
  expect(throws("fd00::/129"), "IPv6 prefix above 128 is rejected");
  expect(throws("10.0.0.0/"), "missing prefix is rejected");
  expect(throws("10.0.0.0/8x"), "garbage prefix is rejected");
  expect(throws("office"), "hostname is rejected");
  expect(throws("10.0.0.0/8,,"), "empty list item is rejected");

  if (failures == 0) std::cout << "registration_policy_test: OK" << std::endl;
  return failures == 0 ? 0 : 1;
}
