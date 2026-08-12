import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import type {
  ConfigureProviderInput,
  ProviderConfigSummary
} from "../../shared/providers/types";
import { ResponsesProviderForm } from "./ResponsesProviderForm";

describe("ResponsesProviderForm", () => {
  it("clears the API Key without leaking an onConfigure rejection", async () => {
    const testValue = ["synthetic", "provider", "credential"].join("-");
    const onConfigure = vi.fn<(
      input: ConfigureProviderInput
    ) => Promise<ProviderConfigSummary | null>>().mockRejectedValue(
      new Error("direct configure rejection")
    );
    render(
      <ResponsesProviderForm
        busy={false}
        onClear={async () => null}
        onConfigure={onConfigure}
        onTest={async () => null}
        preset="qwen-bailian"
        provider={undefined}
        status="ready"
      />
    );
    const form = screen.getByRole("group", { name: "通义千问配置" });
    const credential = within(form).getByLabelText("API Key");

    fireEvent.change(within(form).getByLabelText("Endpoint"), {
      target: { value: "https://dashscope.aliyuncs.com/compatible-mode/v1" }
    });
    fireEvent.change(within(form).getByLabelText("模型 ID"), {
      target: { value: "qwen-max" }
    });
    fireEvent.change(credential, { target: { value: testValue } });
    fireEvent.click(within(form).getByRole("button", { name: "保存并测试" }));

    await waitFor(() => expect(credential).toHaveValue(""));
    expect(onConfigure).toHaveBeenCalledWith(expect.objectContaining({
      providerType: "ThirdPartyAPI",
      preset: "qwen-bailian",
      apiKey: testValue
    }));
    expect(screen.queryByDisplayValue(testValue)).not.toBeInTheDocument();
  });
});
