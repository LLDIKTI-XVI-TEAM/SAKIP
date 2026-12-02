import type { ActiveVisit, PendingVisit } from "@inertiajs/core";
import type { ReactNode } from "react";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { router } from "@inertiajs/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import EffectivePermissionIndex from "@/Pages/Access/EffectivePermissionIndex";
import type { EffectivePermissionIndexProps } from "@/types/effective-permission";

vi.mock("@inertiajs/react", async (original) => ({
    ...(await original<typeof import("@inertiajs/react")>()), Head: () => null, usePage: () => ({ props: { errors: {} }, flash: {} }),
}));
vi.mock("@/Layouts/AuthenticatedLayout", () => ({
    AuthenticatedLayout: ({ children }: { children: ReactNode }) => <main>{children}</main>,
}));
beforeEach(() => { vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ items: [], hasMore: false }), { status: 200 }))); });
afterEach(() => { cleanup(); vi.useRealTimers(); vi.restoreAllMocks(); vi.unstubAllGlobals(); });
const props: EffectivePermissionIndexProps = {
    selectedUser: { id: "target", nama: "Pengguna Sintetis", email: "target@example.test", status: "aktif", role: { id: "role", kode: "pegawai", nama: "Pegawai", aktif: true, in_catalog: true } },
    selectedUnit: { id: "unit-a", nama: "Unit A", status: "aktif" },
    filters: { user_id: "target", unit_id: "unit-a", q: "", scope: "" },
    permissions: [{
        id: "permission", kode: "pengukuran:update", keterangan: "Mengubah pengukuran", scope: "unit", aktif: true,
        decision: { allowed: false, permission: "pengukuran:update", reason: "explicit_deny", roles: [], grants: ["grant"], denies: ["deny"] },
        status: "Dicabut oleh Deny", explanation: "Deny menang atas Grant.",
        sources: [
            { id: "grant", kind: "grant", label: "Grant", unit: { id: "unit-a", nama: "Unit A", status: "aktif" }, alasan: "Hak pengisian", effective: false },
            { id: "deny", kind: "deny", label: "Deny", unit: null, alasan: "Pembatasan sintetis", effective: true },
        ],
    }],
    diagnostics: [], pagination: { page: 1, prev_page_url: null, next_page_url: "/akses/jelaskan-izin?user_id=target&unit_id=unit-a&page=2" },
    diagnosticPagination: { page: 1, prev_page_url: null, next_page_url: null },
};

it("menjelaskan hasil server dan sumber tersimpan tanpa kontrol mutasi", async () => {
    render(<EffectivePermissionIndex {...props} />);
    expect(screen.getByText("Pengguna Sintetis")).toBeTruthy();
    expect(screen.getByText("Dicabut oleh Deny")).toBeTruthy();
    expect(screen.getByText("Deny menang atas Grant.")).toBeTruthy();
    expect(screen.getByText("Alasan: Hak pengisian")).toBeTruthy();
    expect(screen.getByText(/Tersimpan, tidak efektif/)).toBeTruthy();
    expect(screen.getByText(/Pembatasan berlaku/)).toBeTruthy();
    expect(screen.queryByRole("button", { name: /Tambah|Cabut|Simpan|Ubah peran/ })).toBeNull();
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(screen.getByRole("table").querySelectorAll('th[scope="col"]')).toHaveLength(4);
    expect(screen.getByRole("link", { name: "Berikutnya" }).getAttribute("href")).toContain("user_id=target");
    await waitFor(() => expect(screen.queryByText("Memuat unit…")).toBeNull());
});

it("filter dan konteks memakai GET serta mereset page dan menahan navigasi pending", async () => {
    const get = vi.spyOn(router, "get").mockImplementation(() => undefined);
    const post = vi.spyOn(router, "post").mockImplementation(() => undefined);
    const user = userEvent.setup();
    render(<EffectivePermissionIndex {...props} />);
    await user.type(screen.getByRole("searchbox", { name: "Cari kode atau keterangan izin" }), "pengukuran{Enter}");
    expect(get).toHaveBeenCalledWith("/akses/jelaskan-izin", { ...props.filters, q: "pengukuran" }, expect.any(Object));
    const options = get.mock.calls[0][2];
    act(() => options?.onStart?.({} as PendingVisit));
    expect(screen.getByRole("button", { name: "Memuat…" }).hasAttribute("disabled")).toBe(true);
    act(() => options?.onFinish?.({} as ActiveVisit));
    await user.selectOptions(screen.getByRole("combobox", { name: "Konteks pemeriksaan" }), "");
    expect(get).toHaveBeenLastCalledWith("/akses/jelaskan-izin", { ...props.filters, unit_id: null }, expect.any(Object));
    expect(post).not.toHaveBeenCalled();
});

it("empty state tidak mengklaim penolakan sebelum pengguna dipilih", async () => {
    render(<EffectivePermissionIndex {...props} selectedUser={null} permissions={[]} filters={{ ...props.filters, user_id: null }} />);
    expect(screen.getByRole("heading", { name: "Pilih pengguna untuk memulai" })).toBeTruthy();
    expect(screen.queryByRole("table")).toBeNull();
    expect(screen.queryByText("Tidak efektif")).toBeNull();
    await waitFor(() => expect(screen.queryByText("Memuat unit…")).toBeNull());
});

it("diagnosis nonaktif dan di luar katalog dibedakan dari permission aktif", async () => {
    render(<EffectivePermissionIndex {...props} selectedUser={{ ...props.selectedUser!, status: "nonaktif", role: null }}
        permissions={[{ ...props.permissions[0], status: "Pilih unit untuk memeriksa", sources: [] }]}
        diagnostics={[{ ...props.permissions[0], kode: "legacy:read", aktif: false, status: "Tidak efektif", decision: { ...props.permissions[0].decision, reason: "unknown_permission" } }]} />);
    expect(screen.getByText("Tanpa peran resmi")).toBeTruthy();
    expect(screen.getByText(/Pengguna ini tidak memiliki izin efektif/)).toBeTruthy();
    expect(screen.getByText("Pilih unit untuk memeriksa")).toBeTruthy();
    expect(screen.getByRole("heading", { name: "Sumber di luar katalog rilis" })).toBeTruthy();
    expect(screen.getByText("legacy:read")).toBeTruthy();
    await waitFor(() => expect(screen.queryByText("Memuat unit…")).toBeNull());
});

it("unit lookup yang gagal memberi feedback dan dapat dicoba lagi", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValueOnce(new Response("", { status: 403 }))
        .mockResolvedValue(new Response(JSON.stringify({ items: [{ id: "unit-b", nama: "Unit B", status: "nonaktif" }], hasMore: false }), { status: 200 })));
    render(<EffectivePermissionIndex {...props} />);
    await userEvent.setup().click(screen.getByRole("combobox", { name: "Konteks pemeriksaan" }));
    expect(await screen.findByRole("alert")).toHaveProperty("textContent", "Unit belum dapat dimuat. Coba cari kembali.");
    expect(screen.queryByText("Tidak ada unit yang cocok.")).toBeNull();
    await userEvent.setup().click(screen.getByRole("button", { name: "Cari" }));
    expect(await screen.findByRole("option", { name: "Unit B (nonaktif)" })).toBeTruthy();
});
it("pencarian unit dimulai setelah interaksi tanpa request kosong saat mount", async () => {
    const lookup = vi.mocked(fetch);
    render(<EffectivePermissionIndex {...props} />);
    expect(lookup).not.toHaveBeenCalled();
    expect(screen.getByText("Cari unit untuk konteks pemeriksaan")).toBeTruthy();
    expect(screen.queryByText("Tidak ada unit yang cocok.")).toBeNull();
    expect(screen.getByRole("option", { name: "Unit A" })).toBeTruthy();
    await userEvent.setup().type(screen.getByRole("searchbox", { name: "Cari unit" }), "Diagnosis{Enter}");
    expect(lookup).toHaveBeenCalledTimes(1);
    expect(String(lookup.mock.calls[0][0])).toContain("q=Diagnosis&page=1");
    await waitFor(() => expect(screen.queryByText("Memuat unit…")).toBeNull());
    expect(screen.getByText("Tidak ada unit yang cocok.")).toBeTruthy();
    expect(screen.queryByText("Cari unit untuk konteks pemeriksaan")).toBeNull();
});

it("pencarian baru menggantikan request unit pending dan mengabaikan respons lama", async () => {
    let finishOld: (response: Response) => void = () => { throw new Error("Request lama belum dimulai."); };
    const lookup = vi.fn<typeof fetch>().mockImplementationOnce(() => new Promise<Response>((resolve) => { finishOld = resolve; }))
        .mockResolvedValue(new Response(JSON.stringify({ items: [{ id: "latest", nama: "Unit Terbaru", status: "aktif" }], hasMore: false }), { status: 200 }));
    vi.stubGlobal("fetch", lookup);
    const user = userEvent.setup();
    render(<EffectivePermissionIndex {...props} />);
    const search = screen.getByRole("searchbox", { name: "Cari unit" });
    await user.type(search, "lama{Enter}");
    const previousSignal = lookup.mock.calls[0][1]?.signal;
    expect(search.hasAttribute("disabled")).toBe(false);
    expect(screen.getByRole("button", { name: "Cari" }).hasAttribute("disabled")).toBe(false);
    await user.clear(search);
    await user.type(search, "baru{Enter}");
    expect(previousSignal?.aborted).toBe(true);
    expect(await screen.findByRole("option", { name: "Unit Terbaru" })).toBeTruthy();
    await act(async () => { finishOld(new Response(JSON.stringify({ items: [{ id: "old", nama: "Unit Lama", status: "aktif" }], hasMore: false }), { status: 200 })); });
    expect(screen.queryByRole("option", { name: "Unit Lama" })).toBeNull();
    expect(screen.getByRole("option", { name: "Unit Terbaru" })).toBeTruthy();
});

it("lookup unit pending dapat diganti dengan query yang sama tanpa menunggu timeout", async () => {
    const lookup = vi.fn<typeof fetch>().mockImplementation(() => new Promise<Response>(() => {}));
    vi.stubGlobal("fetch", lookup);
    render(<EffectivePermissionIndex {...props} />);
    const search = screen.getByRole("searchbox", { name: "Cari unit" });
    const form = search.closest("form")!;
    fireEvent.change(search, { target: { value: "lama" } });
    fireEvent.submit(form);
    const previousSignal = lookup.mock.calls[0][1]?.signal;
    expect(screen.getByText("Memuat unit…")).toBeTruthy();
    expect(search.hasAttribute("disabled")).toBe(false);
    expect(screen.getByRole("button", { name: "Cari" }).hasAttribute("disabled")).toBe(false);
    lookup.mockResolvedValueOnce(new Response(JSON.stringify({ items: [{ id: "retry", nama: "Unit Pulih", status: "aktif" }], hasMore: false }), { status: 200 }));
    await act(async () => { fireEvent.submit(form); });
    expect(previousSignal?.aborted).toBe(true);
    expect(String(lookup.mock.calls[1][0])).toContain("q=lama&page=1");
    expect(screen.getByRole("option", { name: "Unit Pulih" })).toBeTruthy();
    expect(screen.queryByRole("alert")).toBeNull();
    expect(screen.queryByText("Memuat unit…")).toBeNull();
});

it("respons unit setelah 31 detik tetap diterima selama pencarian belum diganti", async () => {
    vi.useFakeTimers();
    let finish: (response: Response) => void = () => { throw new Error("Request belum dimulai."); };
    const lookup = vi.fn<typeof fetch>().mockImplementation(() => new Promise<Response>((resolve) => { finish = resolve; }));
    vi.stubGlobal("fetch", lookup);
    render(<EffectivePermissionIndex {...props} />);
    fireEvent.focus(screen.getByRole("combobox", { name: "Konteks pemeriksaan" }));
    await act(async () => { await vi.advanceTimersByTimeAsync(31_000); });
    expect(lookup.mock.calls[0][1]?.signal?.aborted).toBe(false);
    expect(screen.getByText("Memuat unit…")).toBeTruthy();
    expect(screen.queryByRole("alert")).toBeNull();
    expect(screen.getByRole("button", { name: "Cari" }).hasAttribute("disabled")).toBe(false);
    await act(async () => { finish(new Response(JSON.stringify({ items: [{ id: "slow", nama: "Unit Lambat", status: "aktif" }], hasMore: false }), { status: 200 })); });
    expect(screen.getByRole("option", { name: "Unit Lambat" })).toBeTruthy();
    expect(screen.getByRole("option", { name: "Unit A" })).toBeTruthy();
    expect(screen.queryByText("Memuat unit…")).toBeNull();
});

it("menyembunyikan fallback allow redundant dan menampilkan strip untuk empty source", async () => {
    render(<EffectivePermissionIndex {...props} permissions={[
        {
            id: "perm-no-allow", kode: "kegiatan:create", keterangan: "Membuat kegiatan pada unit tertentu", scope: "unit", aktif: true,
            decision: { allowed: false, permission: "kegiatan:create", reason: "no_allow", roles: [], grants: [], denies: [] },
            status: "Tidak diberikan", explanation: "Tidak ada sumber allow yang berlaku dalam konteks ini.",
            sources: [],
        },
        {
            id: "perm-allowed", kode: "kegiatan:read", keterangan: "Melihat kegiatan pada unit tertentu", scope: "unit", aktif: true,
            decision: { allowed: true, permission: "kegiatan:read", reason: "allow", roles: ["pegawai"], grants: [], denies: [] },
            status: "Diizinkan", explanation: "Ada sumber izin yang berlaku dan tidak ada Deny yang cocok.",
            sources: [{ id: "role-pegawai", kind: "role", label: "Peran Pegawai", unit: null, alasan: null, effective: true }],
        },
    ]} />);
    expect(screen.getByText("Tidak diberikan")).toBeTruthy();
    expect(screen.queryByText("Tidak ada sumber allow yang berlaku dalam konteks ini.")).toBeNull();
    expect(screen.getByText("-")).toBeTruthy();
    expect(screen.queryByText("Tidak ada sumber dalam konteks ini.")).toBeNull();
    expect(screen.getByText("Diizinkan")).toBeTruthy();
    expect(screen.queryByText("Ada sumber izin yang berlaku dan tidak ada Deny yang cocok.")).toBeNull();
    expect(screen.getByText("Peran Pegawai")).toBeTruthy();
});
