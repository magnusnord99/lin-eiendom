import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { createTestDb } from "./testDb";
import { registrerVerktoy } from "@/lib/mcp/verktoy";

export type Db = Awaited<ReturnType<typeof createTestDb>>;

// Testdatabase med to eiere, hus og prosjekt, og en MCP-klient koblet til som hver av dem.
export async function mcpOppsett() {
  const prisma = await createTestDb();
  const lagBruker = async (navn: string) => {
    const b = await prisma.adminUser.create({ data: { brukernavn: `${navn.toLowerCase()}@yappucci.no`, passord: "x", navn, rolle: "eier" } });
    const server = new McpServer({ name: "test", version: "1.0.0" });
    registrerVerktoy(server, { prisma, bruker: { id: b.id, navn, rolle: "eier" } });
    const [klientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
    await server.connect(serverTransport);
    const klient = new Client({ name: "test-klient", version: "1.0.0" });
    await klient.connect(klientTransport);
    const kall = async (verktoy: string, args: Record<string, unknown> = {}) => {
      const svar = await klient.callTool({ name: verktoy, arguments: args });
      const innhold = svar.content as Array<{ type: string; text: string; data?: string; mimeType?: string }>;
      const tekst = innhold[0].text;
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const data: any = svar.isError || innhold[0].type !== "text" ? null : JSON.parse(tekst);
      return { feil: svar.isError === true, tekst, data, innhold };
    };
    return { id: b.id, kall, klient };
  };
  const magnus = await lagBruker("Magnus");
  const oskar = await lagBruker("Oskar");
  const hus = (await magnus.kall("opprett_eiendom", { tittel: "KJV12", adresse: "Karl Johans vei 12", by: "Ålesund", type: "salg" })).data;
  const eiendomId: number = hus.id;
  const bad: number = (await magnus.kall("opprett_delprosjekt", { eiendomId, navn: "Bad" })).data.id;
  return { prisma, magnus, oskar, eiendomId, bad };
}
