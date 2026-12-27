import { describe, expect, it } from "vitest";
import { buildRosterCsvTemplate, parseRosterCsv } from "./roster-csv";

describe("roster-csv parser", () => {
  const events = [
    { id: "11111111-1111-1111-1111-111111111111", name: "Safari Faculty" },
    { id: "22222222-2222-2222-2222-222222222222", name: "Open Campus" },
  ];

  it("mengurai CSV dengan header, koma, titik koma, dan tab (Google Sheets) untuk seluruh 8 jabatan", () => {
    const csv = [
      "email,jabatan,sub_event",
      "po.ketua@student.its.ac.id,Project Officer,",
      "bph.inti@student.its.ac.id;Badan Pengurus Harian;",
      "A.Kadiv@student.its.ac.id,Kadiv,",
      "wakadiv.div@student.its.ac.id,Wakil Kadiv,",
      "kasubdiv.ops@student.its.ac.id,Kepala Subdivisi,",
      "wakasubdiv.ops@student.its.ac.id;Wakil Kasubdiv;",
      "b.expert@student.its.ac.id;Staf Ahli;",
      "c.staff@student.its.ac.id\tStaff\tSafari Faculty",
    ].join("\n");

    const result = parseRosterCsv(csv, events);
    expect(result.errors).toEqual([]);
    expect(result.valid).toEqual([
      { row: 2, email: "po.ketua@student.its.ac.id", position: "PO", sub_event_id: null, subEventLabel: null },
      { row: 3, email: "bph.inti@student.its.ac.id", position: "BPH", sub_event_id: null, subEventLabel: null },
      { row: 4, email: "a.kadiv@student.its.ac.id", position: "KADIV", sub_event_id: null, subEventLabel: null },
      { row: 5, email: "wakadiv.div@student.its.ac.id", position: "WAKADIV", sub_event_id: null, subEventLabel: null },
      { row: 6, email: "kasubdiv.ops@student.its.ac.id", position: "KASUBDIV", sub_event_id: null, subEventLabel: null },
      { row: 7, email: "wakasubdiv.ops@student.its.ac.id", position: "WAKASUBDIV", sub_event_id: null, subEventLabel: null },
      { row: 8, email: "b.expert@student.its.ac.id", position: "STAFF_AHLI", sub_event_id: null, subEventLabel: null },
      {
        row: 9,
        email: "c.staff@student.its.ac.id",
        position: "STAFF",
        sub_event_id: "11111111-1111-1111-1111-111111111111",
        subEventLabel: "Safari Faculty",
      },
    ]);
  });

  it("mengenali kode singkat PO, BPH, KASUBDIV, WAKASUBDIV, dan alias alternatif", () => {
    const csv = [
      "p1@student.its.ac.id,PO,",
      "p2@student.its.ac.id,Ketua,",
      "p3@student.its.ac.id,BPH,",
      "p4@student.its.ac.id,KASUBDIV,",
      "p5@student.its.ac.id,Kepala Sub Divisi,",
      "p6@student.its.ac.id,WAKASUBDIV,",
      "p7@student.its.ac.id,Wakil Kepala Subdivisi,",
      "p8@student.its.ac.id,Wakil Subdivisi,",
    ].join("\n");

    const result = parseRosterCsv(csv, events);
    expect(result.errors).toEqual([]);
    expect(result.valid.map((item) => item.position)).toEqual([
      "PO",
      "PO",
      "BPH",
      "KASUBDIV",
      "KASUBDIV",
      "WAKASUBDIV",
      "WAKASUBDIV",
      "WAKASUBDIV",
    ]);
  });

  it("menolak domain non-ITS, duplikat, jabatan asing, dan STAFF tanpa sub-event valid", () => {
    const csv = [
      "outsider@gmail.com,KADIV,",
      "a@student.its.ac.id,STAFF,",
      "b@student.its.ac.id,STAFF,Sub Event Fiktif",
      "c@student.its.ac.id,CEO,",
      "d@student.its.ac.id,WAKADIV,",
      "D@STUDENT.ITS.AC.ID,STAFF_AHLI,",
    ].join("\n");

    const result = parseRosterCsv(csv, events);
    expect(result.valid).toHaveLength(1);
    expect(result.valid[0].email).toBe("d@student.its.ac.id");
    expect(result.errors).toHaveLength(5);
    expect(result.errors.map((e) => e.row)).toEqual([1, 2, 3, 4, 6]);
    expect(result.errors[3].reason).toContain("PO, BPH, KADIV, WAKADIV, KASUBDIV, WAKASUBDIV, STAFF_AHLI, atau STAFF");
  });

  it("menghasilkan template CSV yang valid untuk diparsing balik", () => {
    const tpl = buildRosterCsvTemplate("Open Campus");
    const parsed = parseRosterCsv(tpl, events);
    expect(parsed.errors).toEqual([]);
    expect(parsed.valid).toHaveLength(3);
    expect(parsed.valid.map((item) => item.position)).toEqual(["KASUBDIV", "STAFF_AHLI", "STAFF"]);
  });
});
