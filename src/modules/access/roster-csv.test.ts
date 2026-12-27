import { describe, expect, it } from "vitest";
import { buildRosterCsvTemplate, parseRosterCsv } from "./roster-csv";

describe("roster-csv parser", () => {
  const events = [
    { id: "11111111-1111-1111-1111-111111111111", name: "Safari Faculty" },
    { id: "22222222-2222-2222-2222-222222222222", name: "Open Campus" },
  ];

  it("mengurai CSV 3 kolom legacy dengan koma, titik koma, dan tab (Google Sheets) untuk seluruh 8 jabatan", () => {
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
      { row: 2, email: "po.ketua@student.its.ac.id", full_name: null, position: "PO", sub_event_id: null, subEventLabel: null },
      { row: 3, email: "bph.inti@student.its.ac.id", full_name: null, position: "BPH", sub_event_id: null, subEventLabel: null },
      { row: 4, email: "a.kadiv@student.its.ac.id", full_name: null, position: "KADIV", sub_event_id: null, subEventLabel: null },
      { row: 5, email: "wakadiv.div@student.its.ac.id", full_name: null, position: "WAKADIV", sub_event_id: null, subEventLabel: null },
      { row: 6, email: "kasubdiv.ops@student.its.ac.id", full_name: null, position: "KASUBDIV", sub_event_id: null, subEventLabel: null },
      { row: 7, email: "wakasubdiv.ops@student.its.ac.id", full_name: null, position: "WAKASUBDIV", sub_event_id: null, subEventLabel: null },
      { row: 8, email: "b.expert@student.its.ac.id", full_name: null, position: "STAFF_AHLI", sub_event_id: null, subEventLabel: null },
      {
        row: 9,
        email: "c.staff@student.its.ac.id",
        full_name: null,
        position: "STAFF",
        sub_event_id: "11111111-1111-1111-1111-111111111111",
        subEventLabel: "Safari Faculty",
      },
    ]);
  });

  it("mengurai CSV 4 kolom dengan nama lengkap opsional dan pintasan NRP pada kolom 1", () => {
    const csv = [
      "email,jabatan,sub_event,nama",
      "5025261204,KADIV,,Jesen Christofer Sonbai",
      "5025261205@student.its.ac.id;STAFF_AHLI;;Nadia   Kusuma",
      "5025261206\tSTAFF\tOpen Campus\tDimas Mahendra",
      "5025261207,KASUBDIV,,",
    ].join("\n");

    const result = parseRosterCsv(csv, events);
    expect(result.errors).toEqual([]);
    expect(result.valid).toEqual([
      {
        row: 2,
        email: "5025261204@student.its.ac.id",
        full_name: "Jesen Christofer Sonbai",
        position: "KADIV",
        sub_event_id: null,
        subEventLabel: null,
      },
      {
        row: 3,
        email: "5025261205@student.its.ac.id",
        full_name: "Nadia Kusuma",
        position: "STAFF_AHLI",
        sub_event_id: null,
        subEventLabel: null,
      },
      {
        row: 4,
        email: "5025261206@student.its.ac.id",
        full_name: "Dimas Mahendra",
        position: "STAFF",
        sub_event_id: "22222222-2222-2222-2222-222222222222",
        subEventLabel: "Open Campus",
      },
      {
        row: 5,
        email: "5025261207@student.its.ac.id",
        full_name: null,
        position: "KASUBDIV",
        sub_event_id: null,
        subEventLabel: null,
      },
    ]);
  });

  it("mendeteksi duplikat antara NRP dan email penuh yang sama serta header nrp", () => {
    const csv = [
      "nrp,jabatan,sub_event,full_name",
      "5025261999,BPH,,Raka Pratama",
      "5025261999@student.its.ac.id,KADIV,,Raka Duplikat",
    ].join("\n");

    const result = parseRosterCsv(csv, events);
    expect(result.valid).toHaveLength(1);
    expect(result.valid[0].email).toBe("5025261999@student.its.ac.id");
    expect(result.valid[0].full_name).toBe("Raka Pratama");
    expect(result.errors).toHaveLength(1);
    expect(result.errors[0].row).toBe(3);
    expect(result.errors[0].reason).toContain("duplikat");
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

  it("menghasilkan template CSV 4 kolom yang valid untuk diparsing balik", () => {
    const tpl = buildRosterCsvTemplate("Open Campus");
    expect(tpl.split("\n")[0]).toBe("email,jabatan,sub_event,nama");
    const parsed = parseRosterCsv(tpl, events);
    expect(parsed.errors).toEqual([]);
    expect(parsed.valid).toHaveLength(3);
    expect(parsed.valid.map((item) => item.position)).toEqual(["KASUBDIV", "STAFF_AHLI", "STAFF"]);
    expect(parsed.valid.every((item) => Boolean(item.full_name))).toBe(true);
  });
});
