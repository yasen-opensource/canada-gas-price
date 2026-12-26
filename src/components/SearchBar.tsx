"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { Search, Locate } from "lucide-react";

interface Props {
  onSearch: (lat: number, lng: number) => void;
  onUseLocation: () => void;
}

export default function SearchBar({ onSearch, onUseLocation }: Props) {
  const t = useTranslations("Home");
  const [query, setQuery] = useState("");
  const [loading, setLoading] = useState(false);

  async function handleSearch(e: React.FormEvent) {
    e.preventDefault();
    if (!query.trim()) return;
    setLoading(true);
    try {
      const res = await fetch(`/api/geocode?q=${encodeURIComponent(query)}`);
      const data = await res.json();
      if (data?.[0]) {
        onSearch(parseFloat(data[0].lat), parseFloat(data[0].lon));
      }
    } finally {
      setLoading(false);
    }
  }

  return (
    <form onSubmit={handleSearch} className="flex gap-2 w-full max-w-xl">
      <input
        type="text"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        placeholder={t("searchPlaceholder")}
        className="flex-1 px-4 py-2 border rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500"
      />
      <button
        type="submit"
        disabled={loading}
        className="px-4 py-2 bg-blue-600 text-white rounded-lg flex items-center gap-1"
      >
        <Search size={18} />
      </button>
      <button
        type="button"
        onClick={onUseLocation}
        className="px-4 py-2 bg-gray-100 rounded-lg"
        title={t("useLocation")}
      >
        <Locate size={18} />
      </button>
    </form>
  );
}