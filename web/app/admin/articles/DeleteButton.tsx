"use client";

export function DeleteButton({ className, confirm = "Delete this article for good?" }: { className?: string; confirm?: string }) {
  return (
    <button
      type="submit"
      className={className}
      onClick={(e) => { if (!window.confirm(confirm)) e.preventDefault(); }}
    >
      Delete
    </button>
  );
}
