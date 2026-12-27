export default function Loading() {
  return (
    <div className="mx-auto max-w-7xl space-y-6 px-4 py-8 sm:px-6 lg:px-8">
      <div className="rr-page-banner h-28 animate-pulse" />
      <div className="grid gap-6 lg:grid-cols-12">
        <div className="rr-card h-80 animate-pulse lg:col-span-5" />
        <div className="rr-card h-80 animate-pulse lg:col-span-7" />
      </div>
    </div>
  );
}
