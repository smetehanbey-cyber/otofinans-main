import { useEffect, useRef, useState, type FormEvent } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  ArrowUpRight,
  ChevronLeft,
  ChevronRight,
  Pencil,
  Plus,
  Trash2,
  X,
} from "lucide-react";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogOverlay,
  DialogPortal,
  DialogTitle,
} from "@/components/ui/dialog";
import * as DialogPrimitive from "@radix-ui/react-dialog";
import { getShowcaseToken, usePanelSession } from "@/lib/showcase-admin";
import { loadShowcaseListings, makeShowcasePreview, type Listing } from "@/lib/showcase-listings";
import { supabase } from "@/lib/supabase";

const iconButton =
  "grid size-11 shrink-0 place-items-center rounded-full bg-blue-950/90 text-white hover:bg-blue-900 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2";
const field = "mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2";

function ListingEditor({
  listing,
  onSave,
  restoreFocus,
}: {
  listing: Listing | null;
  onSave: () => void;
  restoreFocus: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const token = getShowcaseToken();
    if (!token || busy) return;

    const form = new FormData(event.currentTarget);
    const listingNumber = String(form.get("number")).trim();
    const vehicle = String(form.get("vehicle")).trim();
    const file = form.get("image") as File;
    if (!/^[0-9]{1,20}$/.test(listingNumber) || !vehicle) {
      setError("Araç adını ve rakamlardan oluşan ilan numarasını girin.");
      return;
    }
    if (
      file.size &&
      (!["image/jpeg", "image/png", "image/webp"].includes(file.type) ||
        file.size > 2_000_000)
    ) {
      setError("En fazla 2 MB boyutunda bir JPG, PNG veya WebP seçin.");
      return;
    }

    setBusy(true);
    setError("");
    try {
      const image = file.size
        ? await new Promise<string>((resolve, reject) => {
            const reader = new FileReader();
            reader.onload = () => resolve(String(reader.result));
            reader.onerror = () => reject(reader.error);
            reader.readAsDataURL(file);
          })
        : null;
      if (!image && !listing) {
        setError("Bir araç görseli seçin.");
        return;
      }

      const next = {
        key: listing?.key ?? crypto.randomUUID(),
        listing_number: listingNumber,
        vehicle,
        image_url: image,
      };
      const { error: saveError } = await supabase.rpc("save_showcase_card", {
        operation: listing ? "edit" : "add",
        session_token: token,
        vehicle_key: next.key,
        number_value: next.listing_number,
        vehicle_name: next.vehicle,
        image_value: next.image_url,
        preview_value: file.size ? await makeShowcasePreview(file) : null,
      });
      if (saveError?.code === "P0002") {
        setError("Bu ilan vitrinden kaldırılmış. Güncel liste için sayfayı yenileyin.");
        return;
      }
      if (saveError?.code === "PGRST202") {
        setError("Vitrin kayıt altyapısı henüz veritabanında etkin değil.");
        return;
      }
      if (saveError?.code === "42501") {
        setError(
          "Bu işlem için aktif bir yetkili PIN’iyle giriş yapmalısınız.",
        );
        return;
      }
      if (saveError) throw saveError;
      onSave();
    } catch {
      setError("Araç kaydedilemedi. Lütfen tekrar deneyin.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <DialogContent
      className="max-h-[90dvh] w-[calc(100%-2rem)] overflow-y-auto rounded-2xl"
      onCloseAutoFocus={(event) => {
        event.preventDefault();
        restoreFocus();
      }}
    >
      <DialogTitle>{listing ? "İlanı düzenle" : "Araç ekle"}</DialogTitle>
      <DialogDescription>
        Araç bilgilerini ve Sahibinden ilan numarasını girin.
      </DialogDescription>
      <form onSubmit={save} className="grid gap-4 text-sm">
        <label>
          Araç adı
          <input
            className={field}
            name="vehicle"
            defaultValue={listing?.vehicle}
            maxLength={120}
            required
          />
        </label>
        <label>
          İlan numarası
          <input
            className={field}
            name="number"
            inputMode="numeric"
            pattern="[0-9]{1,20}"
            defaultValue={listing?.listing_number}
            required
          />
        </label>
        <label>
          {listing ? "Yeni görsel (isteğe bağlı)" : "Araç görseli"}
          <input
            className={field}
            name="image"
            type="file"
            accept="image/jpeg,image/png,image/webp"
            required={!listing}
          />
        </label>
        {error && (
          <p role="alert" className="text-red-700">
            {error}
          </p>
        )}
        <button
          disabled={busy}
          className="min-h-11 rounded-xl bg-primary px-4 py-2 font-semibold text-white disabled:opacity-60"
        >
          {busy ? "Kaydediliyor…" : "Kaydet"}
        </button>
      </form>
    </DialogContent>
  );
}

function ExpandedPhoto({ listing }: { listing: Listing }) {
  const [loaded, setLoaded] = useState(false);
  const [failed, setFailed] = useState(false);
  const preview = listing.thumbnail_url;
  return <>
    {!loaded && preview && <img src={preview} alt="" aria-hidden="true"
      className="max-h-[calc(100dvh-7rem)] max-w-full rounded-xl object-contain" />}
    <img src={listing.image_url} alt={listing.vehicle} fetchPriority="high"
      onLoad={() => setLoaded(true)} onError={() => setFailed(true)}
      className={(!loaded && preview ? "absolute inset-0 opacity-0 " : "") +
        "max-h-[calc(100dvh-7rem)] max-w-full rounded-xl object-contain"} />
    {failed && <p role="status" className="text-sm text-white">Tam boy görsel yüklenemedi.</p>}
  </>;
}

const catalogKey = ["showcase-catalog"] as const;

export default function VehicleListings() {
  const { user } = usePanelSession();
  const canManage = Boolean(user && getShowcaseToken());
  const cache = useQueryClient();
  const { data: listings, isError: loadFailed, refetch } = useQuery({
    queryKey: catalogKey, queryFn: ({ signal }) => loadShowcaseListings(signal),
  });
  const [deleting, setDeleting] = useState<string | null>(null);
  const [deleteError, setDeleteError] = useState("");
  const [activeKey, setActiveKey] = useState<string | null>(null);
  const [editor, setEditor] = useState<{ listing: Listing | null } | null>(
    null,
  );
  const touchStart = useRef<{ x: number; y: number } | null>(null);
  const opener = useRef<HTMLButtonElement | null>(null);
  const activeIndex = listings?.findIndex((item) => item.key === activeKey) ?? -1;
  const active = listings?.[activeIndex];

  useEffect(() => {
    const sync = () => { void cache.invalidateQueries({ queryKey: catalogKey }); };
    const channel = supabase.channel("public-showcase-cards")
      .on("postgres_changes", { event: "*", schema: "public", table: "showcase_catalog" }, sync)
      .subscribe(status => { if (status === "SUBSCRIBED") sync(); });
    return () => { void supabase.removeChannel(channel); };
  }, [cache]);

  async function remove(listing: Listing) {
    if (
      !user ||
      deleting ||
      !window.confirm(listing.vehicle + " vitrinden silinsin mi?")
    )
      return;
    setDeleting(listing.key);
    setDeleteError("");
    try {
      const { error } = await supabase.rpc("change_showcase_vehicle", {
        session_token: getShowcaseToken(),
        operation: "delete",
        vehicle_key: listing.key,
      });
      if (error?.code === "42501") {
        setDeleteError(
          "Bu işlem için aktif bir yetkili PIN’iyle giriş yapmalısınız.",
        );
      } else if (error) {
        throw error;
      } else {
        cache.setQueryData<Listing[]>(catalogKey, current => current?.filter(({ key }) => key !== listing.key));
        void refetch();
      }
    } catch {
      setDeleteError("Araç silinemedi. Lütfen tekrar deneyin.");
    } finally {
      setDeleting(null);
    }
  }

  function step(direction: number) {
    if (listings?.length && activeIndex >= 0)
      setActiveKey(listings[(activeIndex + direction + listings.length) % listings.length].key);
  }

  return (
    <section aria-labelledby="vehicle-listings-title" className="bg-white">
      <div className="mx-auto max-w-7xl px-4 py-8 sm:px-6 lg:px-8">
        <h2
          id="vehicle-listings-title"
          className="text-left text-2xl font-bold tracking-tight text-primary sm:text-3xl"
        >
          Satışa Açık Vitrin
        </h2>
        {user && !canManage && (
          <p className="mt-4 text-sm text-slate-600">
            Vitrin düzenleme, veritabanı güncellemesi tamamlandığında etkinleşir.
          </p>
        )}
        {loadFailed ? (
          <p role="alert" className="mt-4">
            Vitrin yüklenemedi.{" "}
            <button
              className="font-semibold text-primary underline"
              onClick={() => void refetch()}
            >
              Tekrar dene
            </button>
          </p>
        ) : !listings ? (
          <p role="status" className="mt-4 text-slate-600">
            Vitrin yükleniyor…
          </p>
        ) : (
          listings.length === 0 && (
            <p className="mt-4 text-slate-600">
              Şu anda vitrinde araç bulunmuyor.
            </p>
          )
        )}
        {deleteError && (
          <p role="alert" className="mt-4 text-red-700">
            {deleteError}
          </p>
        )}
        <ul className="mt-5 grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-5">
          {canManage && listings && (
            <li>
              <button
                type="button"
                aria-label="Araç ekle"
                onClick={(event) => {
                  opener.current = event.currentTarget;
                  setEditor({ listing: null });
                }}
                className="grid aspect-[960/1198] w-full place-items-center rounded-xl border-2 border-dashed border-slate-300 text-primary hover:bg-slate-50"
              >
                <Plus size={36} aria-hidden="true" />
              </button>
            </li>
          )}
          {listings?.map((listing) => (
            <li key={listing.key} className="relative">
              <button
                type="button"
                aria-label={listing.vehicle + " görselini aç"}
                onClick={(event) => {
                  opener.current = event.currentTarget;
                  setActiveKey(listing.key);
                }}
                className="block w-full overflow-hidden rounded-xl border border-slate-200 transition hover:border-primary hover:shadow-md focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
              >
                <img
                  src={listing.thumbnail_url ?? listing.image_url}
                  alt={listing.vehicle}
                  width={960}
                  height={1198}
                  loading="lazy"
                  decoding="async"
                  className="aspect-[960/1198] w-full object-contain"
                />
              </button>
              {canManage && (
                <button
                  type="button"
                  disabled={deleting !== null}
                  aria-label={listing.vehicle + " ilanını sil"}
                  onClick={() => void remove(listing)}
                  className={
                    iconButton + " absolute left-2 top-2 disabled:opacity-60"
                  }
                >
                  <Trash2 size={17} aria-hidden="true" />
                </button>
              )}
              {canManage && (
                <button
                  type="button"
                  aria-label={listing.vehicle + " ilanını düzenle"}
                  title="İlanı düzenle"
                  onClick={(event) => {
                    opener.current = event.currentTarget;
                    setEditor({ listing });
                  }}
                  className={iconButton + " absolute right-2 top-2"}
                >
                  <Pencil size={17} aria-hidden="true" />
                </button>
              )}
            </li>
          ))}
        </ul>
      </div>

      <Dialog
        open={Boolean(active)}
        onOpenChange={(open) => {
          if (!open) setActiveKey(null);
        }}
      >
        <DialogPortal>
          <DialogOverlay className="bg-blue-950/75 backdrop-blur-md motion-reduce:animate-none" />
          <DialogPrimitive.Content
            className="pointer-events-none fixed inset-0 z-50 grid place-items-center p-3 outline-none"
            onCloseAutoFocus={(event) => {
              event.preventDefault();
              opener.current?.focus();
            }}
            onKeyDown={(event) => {
              if (event.key === "ArrowLeft") {
                event.preventDefault();
                step(-1);
              }
              if (event.key === "ArrowRight") {
                event.preventDefault();
                step(1);
              }
            }}
          >
            {active && (
              <div className="pointer-events-auto relative flex w-fit max-w-full flex-col items-center gap-3 rounded-2xl bg-blue-950 p-2 shadow-2xl animate-in fade-in zoom-in-95 duration-200 motion-reduce:animate-none">
                <DialogTitle className="sr-only">{active.vehicle}</DialogTitle>
                <DialogDescription className="sr-only">
                  {activeIndex + 1} / {listings.length}
                </DialogDescription>
                <DialogClose
                  aria-label="Görseli kapat"
                  className={iconButton + " absolute right-3 top-3 z-10"}
                >
                  <X size={21} />
                </DialogClose>
                <div
                  className="relative touch-pan-y"
                  onTouchStart={(event) => {
                    const touch = event.touches[0];
                    touchStart.current = { x: touch.clientX, y: touch.clientY };
                  }}
                  onTouchCancel={() => {
                    touchStart.current = null;
                  }}
                  onTouchEnd={(event) => {
                    const start = touchStart.current;
                    touchStart.current = null;
                    if (!start) return;
                    const touch = event.changedTouches[0];
                    const dx = touch.clientX - start.x;
                    const dy = touch.clientY - start.y;
                    if (Math.abs(dx) > 45 && Math.abs(dx) > Math.abs(dy))
                      step(dx < 0 ? 1 : -1);
                  }}
                >
                  <ExpandedPhoto key={active.image_url} listing={active} />
                  <button
                    type="button"
                    aria-label="Önceki araç"
                    onClick={() => step(-1)}
                    className={
                      iconButton + " absolute left-2 top-1/2 -translate-y-1/2"
                    }
                  >
                    <ChevronLeft />
                  </button>
                  <button
                    type="button"
                    aria-label="Sonraki araç"
                    onClick={() => step(1)}
                    className={
                      iconButton + " absolute right-2 top-1/2 -translate-y-1/2"
                    }
                  >
                    <ChevronRight />
                  </button>
                </div>
                <a
                  href={
                    "https://www.sahibinden.com/kelime-ile-arama?query_text=" +
                    active.listing_number
                  }
                  target="_blank"
                  rel="noopener noreferrer"
                  className="mb-1 inline-flex min-h-11 items-center gap-2 rounded-xl bg-[#ffe000] px-4 text-sm font-bold text-black hover:bg-[#ffea52]"
                >
                  Sahibinden.com’da göster{" "}
                  <ArrowUpRight size={16} aria-hidden="true" />
                </a>
              </div>
            )}
          </DialogPrimitive.Content>
        </DialogPortal>
      </Dialog>

      <Dialog
        open={Boolean(editor)}
        onOpenChange={(open) => {
          if (!open) setEditor(null);
        }}
      >
        {editor && canManage && (
          <ListingEditor
            listing={editor.listing}
            restoreFocus={() => opener.current?.focus()}
            onSave={() => {
              void refetch();
              setEditor(null);
            }}
          />
        )}
      </Dialog>
    </section>
  );
}
