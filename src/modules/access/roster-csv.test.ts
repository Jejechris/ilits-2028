import { describe, expect, it } from "vitest";
import { buildRosterCsvTemplate, parseRosterCsv } from "./roster-csv";

describe("roster-csv parser", () => {
  const events = [
    { id: "11111111-1111-1111-1111-111111111111", name: "Safari Faculty" },
    { id: "22222222-2222-2222-2222-222222222222", name: "Open Campus" },
  ];

  it("mengurai CSV dengan header, koma, titik koma, dan tab (Google Sheets)", () => {
    const csv = [
      "email,jabatan,sub_event",
      "A.Kadiv@student.its.ac.id,Kadiv,",
      "b.expert@student.its.ac.id;Staf Ahli;",
      "c.staff@student.its.ac.id\tStaff\tSafari Faculty",
    ].join("\n");

    const result = parseRosterCsv(csv, events);
    expect(result.errors).toEqual([]);
    expect(result.valid).toEqual([
      { row: 2, email: "a.kadiv@student.its.ac.id", position: "KADIV", sub_event_id: null, subEventLabel: null },
      { row: 3, email: "b.expert@student.its.ac.id", position: "STAFF_AHLI", sub_event_id: null, subEventLabel: null },
      {
        row: 4,
        email: "c.staff@student.its.ac.id",
        position: "STAFF",
        sub_event_id: "11111111-1111-1111-1111-111111111111",
        subEventLabel: "Safari Faculty",
      },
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
  });

  it("menghasilkan template CSV yang valid untuk diparsing balik", () => {
    const tpl = buildRosterCsvTemplate("Open Campus");
    const parsed = parseRosterCsv(tpl, events);
    expect(parsed.errors).toEqual([]);
    expect(parsed.valid).toHaveLength(3);
  });
});
