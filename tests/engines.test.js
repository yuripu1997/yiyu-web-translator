import { describe, expect, it, vi } from "vitest";
import { alibaba, signAlibabaRpc } from "../src/background/engines/alibaba.js";
import { microsoft, resetMicrosoftSession } from "../src/background/engines/microsoft.js";
import { deepl } from "../src/background/engines/deepl.js";
import { tencent } from "../src/background/engines/tencent.js";
import { parseTranslations } from "../src/background/engines/llm.js";

describe("阿里云", () => {
  it("RPC 签名与官方示例一致", async () => {
    const signature = await signAlibabaRpc({
      AccessKeyId: "testid", Action: "DescribeDedicatedHosts", Format: "JSON", RegionId: "cn-beijing",
      SignatureMethod: "HMAC-SHA1", SignatureNonce: "edb2b34af0af9a6d14deaf7c1a5315eb", SignatureVersion: "1.0",
      Timestamp: "2023-03-13T08:34:30Z", Version: "2014-05-26",
    }, "testsecret", "GET");
    expect(signature).toBe("9NaGiOspFP5UPcwX8Iwt2YJXXuk=");
  });

  it("GetBatchTranslate：按 index 回填，逐段错误不影响其他段", async () => {
    const fetch = vi.fn(async (_url, init) => {
      const params = new URLSearchParams(init.body);
      expect(params.get("Action")).toBe("GetBatchTranslate");
      expect(params.get("FormatType")).toBe("html");
      expect(params.get("TargetLanguage")).toBe("zh");
      expect(JSON.parse(params.get("SourceText"))).toEqual({ 0: "a", 1: "b" });
      return new Response(JSON.stringify({
        Code: 200,
        TranslatedList: [
          { index: "1", code: "200", translated: "乙" },
          { index: "0", code: "107", message: "TranslateError" },
        ],
      }));
    });
    const result = await alibaba.translate(["a", "b"], { from: "auto", to: "zh-CN", fetch, config: { accessKeyId: "id", accessKeySecret: "s" } });
    expect(result.translations).toEqual([null, "乙"]);
    expect(result.errors[0]).toBeTruthy();
  });

  it("Throttling 视为可重试，AccessKey 错误视为致命", async () => {
    const make = (Code) => vi.fn(async () => new Response(JSON.stringify({ Code, Message: "x" }), { status: Code.startsWith("Throttling") ? 400 : 404 }));
    const config = { accessKeyId: "id", accessKeySecret: "s" };
    await expect(alibaba.translate(["a"], { to: "zh-CN", fetch: make("Throttling.User"), config })).rejects.toMatchObject({ retryable: true, fatal: false });
    await expect(alibaba.translate(["a"], { to: "zh-CN", fetch: make("InvalidAccessKeyId.NotFound"), config })).rejects.toMatchObject({ fatal: true });
  });
});

describe("微软（Bing）", () => {
  it("多段合并成一次请求并按 <div s=N> 拆回；401 时刷新令牌重试一次", async () => {
    resetMicrosoftSession();
    let translateCalls = 0;
    const fetch = vi.fn(async (url, init) => {
      if (String(url).startsWith("https://www.bing.com/translator")) {
        return new Response('IG:"ABC" data-iid="translator.5028" params_AbusePreventionHelper = [123,"tok",3600000]');
      }
      translateCalls += 1;
      if (translateCalls === 1) return new Response('{"ShowCaptcha":false}', { status: 401 });
      const body = new URLSearchParams(init.body);
      expect(body.get("to")).toBe("zh-Hans");
      expect(body.get("text")).toBe("<div s=0>Hi</div><div s=1>Bye <a i=0>now</a></div>");
      return new Response(JSON.stringify([{ translations: [{ text: "<div s=0>嗨</div><div s=1>再见<a i=0>现在</a></div>" }], detectedLanguage: { language: "en" } }]));
    });
    const result = await microsoft.translate(["Hi", "Bye <a i=0>now</a>"], { from: "auto", to: "zh-CN", fetch });
    expect(result.translations).toEqual(["嗨", "再见<a i=0>现在</a>"]);
    expect(translateCalls).toBe(2);
  });
});

describe("DeepL", () => {
  it(":fx 结尾的 Key 使用免费端点，456 视为额度用尽", async () => {
    const fetch = vi.fn(async (url) => {
      expect(url).toBe("https://api-free.deepl.com/v2/translate");
      return new Response(JSON.stringify({ message: "Quota exceeded" }), { status: 456 });
    });
    await expect(deepl.translate(["a"], { to: "zh-CN", fetch, config: { apiKey: "abc:fx" } })).rejects.toMatchObject({ fatal: true });
  });
});

describe("腾讯云", () => {
  it("缺少密钥时报致命错误", async () => {
    await expect(tencent.translate(["a"], { to: "zh-CN", fetch: vi.fn(), config: {} })).rejects.toMatchObject({ fatal: true });
  });
});

describe("大模型输出解析", () => {
  it("支持对象、数组、代码块，缺失段为 null", () => {
    expect(parseTranslations('```json\n{"0":"甲","1":"乙"}\n```', 2)).toEqual(["甲", "乙"]);
    expect(parseTranslations('["甲","乙"]', 2)).toEqual(["甲", "乙"]);
    expect(parseTranslations('{"0":"甲"}', 2)).toEqual(["甲", null]);
    expect(parseTranslations("抱歉我无法翻译", 1)).toEqual([null]);
  });
});
