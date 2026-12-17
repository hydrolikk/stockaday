"use client";

export function DeleteButton({ className }: { className?: string }) {
  return (
    <button
      type="submit"
      className={className}
      onClick={(e) => { if (!window.confirm("Delete this article for good?")) e.preventDefault(); }}
    >
      Delete
    </button>
  );
}
