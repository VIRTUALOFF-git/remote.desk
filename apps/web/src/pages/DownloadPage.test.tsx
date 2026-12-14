import { render, screen, within } from "@testing-library/react";
import { DownloadPage } from "./DownloadPage";

const VERSIONS = [
  "virtualoff-remote-windows.exe  ←  virtualoff-remote-win-x64-v1.7.10.10.exe",
  "virtualoff-remote-windows-portable.zip  ←  virtualoff-remote-win-x64-portable-v1.7.10.10.zip",
].join("\n");

const loadOk = () => Promise.resolve(VERSIONS);

describe("download page", () => {
  it("on Windows offers the one-time program first, with its version", async () => {
    render(<DownloadPage platform="windows" loadVersions={loadOk} />);
    const main = screen.getByRole("region", { name: "Скачать для вашего компьютера" });
    const links = within(main).getAllByRole("link");
    expect(links[0]).toHaveAttribute("href", "/download/virtualoff-remote-windows-portable.zip");
    expect(links[0]).toHaveTextContent("без установки");
    expect(await within(main).findAllByText(/версия 1\.7\.10\.10/)).not.toHaveLength(0);
  });

  it("on a Mac offers both chips and explains how to tell them apart", () => {
    render(<DownloadPage platform="mac" loadVersions={loadOk} />);
    const main = screen.getByRole("region", { name: "Скачать для вашего компьютера" });
    expect(within(main).getAllByRole("link").map((a) => a.getAttribute("href"))).toEqual([
      "/download/virtualoff-remote-mac-apple-silicon.pkg",
      "/download/virtualoff-remote-mac-intel.pkg",
    ]);
    expect(screen.getByText(/Об этом Mac/)).toBeInTheDocument();
    expect(screen.getByText(/Конфиденциальность и безопасность/)).toBeInTheDocument();
  });

  it("on a phone asks to open the page on a computer", () => {
    render(<DownloadPage platform="mobile" loadVersions={loadOk} />);
    expect(screen.getByText(/Откройте эту страницу на компьютере/)).toBeInTheDocument();
    expect(screen.queryByRole("region", { name: "Скачать для вашего компьютера" })).not.toBeInTheDocument();
  });

  it("on Linux says there is no program yet", () => {
    render(<DownloadPage platform="linux" loadVersions={loadOk} />);
    expect(screen.getByText(/Для Linux программы пока нет/)).toBeInTheDocument();
  });

  it("always lists every file and the checksums", () => {
    render(<DownloadPage platform="unknown" loadVersions={loadOk} />);
    const all = screen.getByRole("region", { name: "Все версии" });
    expect(within(all).getAllByRole("link").map((a) => a.getAttribute("href"))).toEqual([
      "/download/virtualoff-remote-windows-portable.zip",
      "/download/virtualoff-remote-windows.exe",
      "/download/virtualoff-remote-mac-apple-silicon.pkg",
      "/download/virtualoff-remote-mac-intel.pkg",
      "/download/SHA256SUMS.txt",
    ]);
  });

  it("still works when the version list cannot be loaded", async () => {
    render(<DownloadPage platform="windows" loadVersions={() => Promise.reject(new Error("нет сети"))} />);
    expect(screen.getAllByRole("link").length).toBeGreaterThan(0);
    await Promise.resolve();
    expect(screen.queryByText(/версия/)).not.toBeInTheDocument();
  });
});
