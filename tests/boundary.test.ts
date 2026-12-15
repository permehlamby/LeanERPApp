import { describe, it, expect } from "vitest";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { READ_COMMANDS, POST_COMMANDS, ACCOUNT_WRITE_COMMANDS, ORGANISATION_WRITE_COMMANDS, CLEARING_COMMANDS, REVERSAL_COMMANDS } from "../src/core/allowlist";
import { changedFields, diffOf, permissionsOf } from "../src/core/writes";

const spec = JSON.parse(readFileSync("contract/openapi.json", "utf8"));
const walk = (d: string): string[] =>
  readdirSync(d).flatMap((n) => {
    const p = join(d, n);
    return statSync(p).isDirectory() ? (n === "node_modules" ? [] : walk(p)) : [p];
  });

describe("boundary to the core", () => {
  it("every allowed command exists in the contract", () => {
    for (const c of [...READ_COMMANDS, ...POST_COMMANDS, ...ACCOUNT_WRITE_COMMANDS, ...ORGANISATION_WRITE_COMMANDS, ...CLEARING_COMMANDS, ...REVERSAL_COMMANDS]) expect(spec.paths[`/v1/${c}`], c).toBeDefined();
  });

  it("read commands need read.*; only journal-documents:post needs journal.post", () => {
    for (const c of READ_COMMANDS) expect(spec.paths[`/v1/${c}`].post["x-permission"], c).toMatch(/^read\./);
    for (const c of POST_COMMANDS) expect(spec.paths[`/v1/${c}`].post["x-permission"], c).toBe("journal.post");
  });

  it("source has no database client or reference to the core repo", () => {
    const files = walk("src").filter(
      (f) => /\.(ts|tsx)$/.test(f) && !f.endsWith("schema.d.ts") && !f.endsWith("allowlist.ts"),
    );
    const banned = [/from ["']pg["']/, /postgres(ql)?:\/\//i, /SERVICE_ROLE/i, /CORE_DB/i, /finance-core/i];
    for (const f of files) {
      const t = readFileSync(f, "utf8");
      for (const b of banned) expect(t, `${f} matches ${b}`).not.toMatch(b);
    }
  });

  it(".env.example holds no core database credentials", () => {
    const live = readFileSync(".env.example", "utf8")
      .split("\n")
      .filter((l) => !l.startsWith("#"))
      .join("\n");
    expect(live).not.toMatch(/DATABASE_URL|SERVICE_ROLE|postgres/i);
  });
});

describe("account maintenance (the one write exception)", () => {
  it("is exactly the four gl-accounts commands and they need write.config", () => {
    expect([...ACCOUNT_WRITE_COMMANDS].sort()).toEqual(["gl-accounts:create", "gl-accounts:deactivate", "gl-accounts:reactivate", "gl-accounts:update"]);
    for (const c of ACCOUNT_WRITE_COMMANDS) expect(spec.paths[`/v1/${c}`].post["x-permission"], c).toBe("write.config");
  });
  it("sends only changed fields and reads permissions from the token", () => {
    expect(changedFields({ name: "A", tax_code_rule: "FORBIDDEN" }, { name: "A", tax_code_rule: "OPTIONAL" })).toEqual({ tax_code_rule: "OPTIONAL" });
    const token = `x.${btoa(JSON.stringify({ permissions: ["read.config", "write.config"] }))}.y`;
    expect(permissionsOf(token)).toEqual(["read.config", "write.config"]);
    expect(permissionsOf("garbage")).toEqual([]);
  });
});

describe("organisation maintenance (the second write exception)", () => {
  it("is exactly groups, company data and dimension values, with write.config and write.master", () => {
    expect([...ORGANISATION_WRITE_COMMANDS].sort()).toEqual([
      "companies:activate", "companies:copy-setup", "companies:create", "companies:update",
      "company-groups:create", "company-groups:deactivate", "company-groups:reactivate", "company-groups:update",
      "dimension-values:create", "dimension-values:deactivate", "dimension-values:reactivate", "dimension-values:update",
      "fiscal-years:open", "group-memberships:assign",
    ]);
    for (const c of ORGANISATION_WRITE_COMMANDS) {
      const expected = c.startsWith("dimension-values:") ? "write.master" : c === "companies:activate" ? "company.activate" : c === "companies:copy-setup" ? "company.copy_setup" : c === "fiscal-years:open" ? "period.admin" : "write.config";
      expect(spec.paths[`/v1/${c}`].post["x-permission"], c).toBe(expected);
    }
  });
  it("sends only changed fields", () => {
    expect(diffOf({ a: "1", b: null as string | null }, { a: "1", b: "x" })).toEqual({ b: "x" });
  });
});

describe("clearing (the third write exception)", () => {
  it("is exactly clearings:post and clearings:reset, with clearing.post and clearing.reset", () => {
    expect([...CLEARING_COMMANDS]).toEqual(["clearings:post", "clearings:reset"]);
    expect(spec.paths["/v1/clearings:post"].post["x-permission"]).toBe("clearing.post");
    expect(spec.paths["/v1/clearings:reset"].post["x-permission"]).toBe("clearing.reset");
  });
  it("reversal of a document is exactly journal-documents:reverse with journal.reverse", () => {
    expect([...REVERSAL_COMMANDS]).toEqual(["journal-documents:reverse"]);
    expect(spec.paths["/v1/journal-documents:reverse"].post["x-permission"]).toBe("journal.reverse");
  });
});
