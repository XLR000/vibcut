import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { WorkbenchShell } from "./WorkbenchShell";

describe("WorkbenchShell", () => {
  it("renders the required rail entries and lightweight timeline", () => {
    render(<WorkbenchShell />);

    expect(screen.getByRole("navigation", { name: "主导航" })).toBeInTheDocument();
    expect(screen.getByTitle("Agent")).toBeInTheDocument();
    expect(screen.getByTitle("素材")).toBeInTheDocument();
    expect(screen.getByTitle("Skills")).toBeInTheDocument();
    expect(screen.getByTitle("导出")).toBeInTheDocument();
    expect(screen.getByTitle("设置")).toBeInTheDocument();
    expect(screen.getByRole("region", { name: "轻量时间线" })).toHaveTextContent("视频结果");
    expect(screen.getByRole("region", { name: "轻量时间线" })).toHaveTextContent("字幕");
  });
});
