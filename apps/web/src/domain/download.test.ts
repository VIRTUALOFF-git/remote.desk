import { DOWNLOADS, detectPlatform, downloadUrl, parseVersions, primaryDownloads } from "./download";

const UA = {
  windows: "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36",
  mac: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Safari/605.1.15",
  linux: "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36",
  android: "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Mobile Safari/537.36",
  iphone: "Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1",
};

describe("detectPlatform", () => {
  it("recognises desktop systems", () => {
    expect(detectPlatform(UA.windows, 0)).toBe("windows");
    expect(detectPlatform(UA.mac, 0)).toBe("mac");
    expect(detectPlatform(UA.linux, 0)).toBe("linux");
  });

  it("treats phones as mobile, including Android that says Linux", () => {
    expect(detectPlatform(UA.android, 5)).toBe("mobile");
    expect(detectPlatform(UA.iphone, 5)).toBe("mobile");
  });

  it("treats an iPad that pretends to be a Mac as mobile", () => {
    expect(detectPlatform(UA.mac, 5)).toBe("mobile");
  });

  it("returns unknown for anything else", () => {
    expect(detectPlatform("", 0)).toBe("unknown");
    expect(detectPlatform("SomeBot/1.0", 0)).toBe("unknown");
  });
});

describe("parseVersions", () => {
  it("reads the version of each published file", () => {
    const text = [
      "virtualoff-remote-windows.exe  ←  virtualoff-remote-win-x64-v1.7.10.10.exe",
      "virtualoff-remote-mac-intel.pkg  ←  virtualoff-remote-macos-x64-v1.7.10.4.pkg\r",
      "",
    ].join("\n");
    expect(parseVersions(text)).toEqual({
      "virtualoff-remote-windows.exe": "1.7.10.10",
      "virtualoff-remote-mac-intel.pkg": "1.7.10.4",
    });
  });

  it("skips lines it does not understand", () => {
    expect(parseVersions("мусор\n<html>oops</html>\nfile.exe ← without-version.exe")).toEqual({});
  });
});

describe("downloads", () => {
  it("builds links inside /download/", () => {
    expect(downloadUrl("virtualoff-remote-windows.exe")).toBe("/download/virtualoff-remote-windows.exe");
  });

  it("offers the one-time Windows program first, then the installer", () => {
    expect(primaryDownloads("windows").map((d) => d.file)).toEqual([
      "virtualoff-remote-windows-portable.zip",
      "virtualoff-remote-windows.exe",
    ]);
  });

  it("offers both Mac versions on a Mac", () => {
    expect(primaryDownloads("mac").map((d) => d.file)).toEqual([
      "virtualoff-remote-mac-apple-silicon.pkg",
      "virtualoff-remote-mac-intel.pkg",
    ]);
  });

  it("offers nothing specific where there is no program", () => {
    expect(primaryDownloads("linux")).toEqual([]);
    expect(primaryDownloads("mobile")).toEqual([]);
    expect(primaryDownloads("unknown")).toEqual([]);
  });

  it("lists every published file exactly once", () => {
    const files = DOWNLOADS.map((d) => d.file);
    expect(new Set(files).size).toBe(4);
  });
});
