import { getTranslations } from "next-intl/server";

/** A grey bar of the given size (decorative). */
function Bone({ className }: { className: string }) {
  return (
    <div
      className={`rounded-sm bg-stone motion-safe:animate-pulse ${className}`}
    />
  );
}

/**
 * Shape of the student home while its data loads (ficha, section 6): the
 * same blocks in the same places, so nothing jumps when the content arrives.
 * Selecting another cell or tab keeps the current page instead (React keeps
 * what is on screen during a navigation).
 */
export async function HomeSkeleton() {
  const t = await getTranslations("StudentHome");
  return (
    <div role="status" className="flex flex-col gap-8">
      <span className="sr-only">{t("loading")}</span>
      <div aria-hidden="true" className="flex flex-col gap-8">
        <Bone className="h-3 w-56" />
        <div className="flex flex-wrap items-end gap-8">
          <div className="flex min-w-0 flex-[999_1_480px] flex-col gap-3.5">
            <Bone className="h-4 w-28" />
            <Bone className="h-10 w-[85%]" />
            <Bone className="h-10 w-[60%]" />
            <Bone className="mt-1 h-5 w-[75%]" />
          </div>
          <div className="flex max-w-[440px] flex-[1_1_300px] flex-col gap-3 rounded-lg border bg-surface px-[22px] py-5">
            <Bone className="h-3 w-24" />
            <Bone className="h-6 w-[80%]" />
            <Bone className="h-4 w-full" />
            <Bone className="mt-1 h-10 w-36 rounded-[9px]" />
          </div>
        </div>
        <div className="flex flex-col">
          <div className="flex gap-1 border-b">
            {["w-48", "w-40", "w-44", "w-36"].map((w) => (
              <div key={w} className="flex h-11 items-center px-4">
                <Bone className={`h-4 ${w}`} />
              </div>
            ))}
          </div>
          <div className="flex flex-col gap-4 rounded-b-lg border border-t-0 bg-surface px-6 pt-[22px] pb-5">
            <Bone className="h-6 w-72" />
            <div className="flex gap-1">
              {[1, 2, 3, 4, 5].map((n) => (
                <div key={n} className="flex flex-1 flex-col gap-2">
                  <Bone className="h-2.5 w-full" />
                  <Bone className="h-3 w-20" />
                  <Bone className="h-3.5 w-28" />
                </div>
              ))}
            </div>
          </div>
        </div>
        <div className="flex flex-wrap items-start gap-7">
          <div className="flex min-w-0 flex-[999_1_560px] flex-col gap-3.5">
            <Bone className="h-7 w-80" />
            <div className="grid grid-cols-5 gap-1.5 rounded-lg border bg-surface p-2.5">
              {Array.from({ length: 25 }, (_, i) => i).map((i) => (
                <Bone key={i} className="h-[84px] rounded-md" />
              ))}
            </div>
          </div>
          <div className="flex min-w-0 flex-[1_1_340px] flex-col gap-4 rounded-lg border bg-surface p-[22px]">
            <Bone className="h-3 w-40" />
            <Bone className="h-7 w-[85%]" />
            <Bone className="h-16 w-full" />
            <Bone className="h-32 w-full" />
          </div>
        </div>
      </div>
    </div>
  );
}
