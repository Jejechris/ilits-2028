import { describe, expect, it } from "vitest";
import {
  buildGoogleEditUrl,
  buildGoogleEmbedUrl,
  classifyDriveMime,
  formatFileSize,
  parseGoogleResourceUrl,
} from "./google-url";

describe("parseGoogleResourceUrl", () => {
  it("mengenali tautan folder Google Drive resmi", () => {
    const parsed = parseGoogleResourceUrl("https://drive.google.com/drive/folders/1AbCdEfGhIjKlMnOpQrStUvWx?usp=sharing");
    expect(parsed).toEqual({
      kind: "DRIVE_FOLDER",
      externalId: "1AbCdEfGhIjKlMnOpQrStUvWx",
      normalizedUrl: "https://drive.google.com/drive/folders/1AbCdEfGhIjKlMnOpQrStUvWx",
    });
  });

  it("mengenali tautan Google Sheets resmi", () => {
    const parsed = parseGoogleResourceUrl("https://docs.google.com/spreadsheets/d/1ZyXwVuTsRqPoNmLkJiHgFeDc/edit#gid=0");
    expect(parsed).toEqual({
      kind: "SPREADSHEET",
      externalId: "1ZyXwVuTsRqPoNmLkJiHgFeDc",
      normalizedUrl: "https://docs.google.com/spreadsheets/d/1ZyXwVuTsRqPoNmLkJiHgFeDc/edit",
    });
  });

  it("menolak domain selain Google Drive/Sheets dan protokol tidak aman", () => {
    expect(parseGoogleResourceUrl("http://drive.google.com/drive/folders/1AbCdEfGhIjKlMnOpQrSt")).toBeNull();
    expect(parseGoogleResourceUrl("https://evil.example.com/drive/folders/1AbCdEfGhIjKlMnOpQrSt")).toBeNull();
    expect(parseGoogleResourceUrl("https://docs.google.com/spreadsheets/d/short/edit")).toBeNull();
  });

  it("menolak jenis sumber yang tidak cocok", () => {
    expect(
      parseGoogleResourceUrl("https://docs.google.com/spreadsheets/d/1ZyXwVuTsRqPoNmLkJiHgFeDc/edit", "DRIVE_FOLDER"),
    ).toBeNull();
  });
});

describe("buildGoogleEmbedUrl dan helper tampilan", () => {
  it("membangun URL embed & edit untuk folder, spreadsheet, dan Canva", () => {
    expect(buildGoogleEmbedUrl("DRIVE_FOLDER", "1AbCdEfGhIjKlMnOpQrSt"))
      .toBe("https://drive.google.com/embeddedfolderview?id=1AbCdEfGhIjKlMnOpQrSt#list");
    expect(buildGoogleEmbedUrl("SPREADSHEET", "1ZyXwVuTsRqPoNmLkJiHgFeDc"))
      .toBe("https://docs.google.com/spreadsheets/d/1ZyXwVuTsRqPoNmLkJiHgFeDc/htmlembed?widget=true");
    expect(buildGoogleEditUrl("SPREADSHEET", "1ZyXwVuTsRqPoNmLkJiHgFeDc"))
      .toBe("https://docs.google.com/spreadsheets/d/1ZyXwVuTsRqPoNmLkJiHgFeDc/edit?embedded=true");
    expect(buildGoogleEmbedUrl("CANVA", "DAF1234567890"))
      .toBe("https://www.canva.com/design/DAF1234567890/view?embed");
    expect(buildGoogleEditUrl("DRIVE_FOLDER", "1AbCdEfGhIjKlMnOpQrSt")).toBeUndefined();
  });

  it("mengklasifikasikan MIME type dan ukuran file", () => {
    expect(classifyDriveMime("application/vnd.google-apps.folder")).toBe("folder");
    expect(classifyDriveMime("application/vnd.google-apps.spreadsheet")).toBe("sheet");
    expect(classifyDriveMime("application/pdf")).toBe("pdf");
    expect(classifyDriveMime("image/webp")).toBe("image");
    expect(formatFileSize(0)).toBe("—");
    expect(formatFileSize(2048)).toBe("2.0 KB");
  });
});
