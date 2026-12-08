import { cn } from "@/lib/utils";

/**
 * Ícone oficial da PlayStation ("PS") extraído do SVG oficial de playstation.com.
 */
export function PlayStationIcon({ className = "h-4 w-4" }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 60 47"
      fill="currentColor"
      aria-hidden="true"
      className={className}
    >
      <path d="M4.503 39.988C-.228 38.633-1.017 35.816 1.139 34.193c1.994-1.503 5.387-2.629 5.387-2.629l14.01-5.057v5.764l-10.081 3.664c-1.783.65-2.056 1.568-.607 2.048 1.448.481 4.068.344 5.853-.306l4.835-1.781v5.156c-.306.057-.647.113-.964.165-4.837.804-9.99.469-15.069-1.229zm29.558.6l15.72-5.684c1.785-.65 2.058-1.567.609-2.048-1.449-.481-4.07-.344-5.854.306l-10.475 3.745v-5.96l.605-.208s3.026-1.087 7.282-1.564c4.256-.476 9.468.064 13.559 1.637 4.612 1.479 5.131 3.659 3.958 5.161-1.172 1.501-4.044 2.57-4.044 2.57l-21.36 7.789v-5.744zM35.899 3.746c8.277 2.883 11.082 6.473 11.082 14.561 0 7.882-4.794 10.871-10.887 7.886V11.503c0-1.722-.311-3.309-1.906-3.76-1.222-.398-1.98.755-1.98 2.477V47l-9.773-3.149V0c4.156.782 10.21 2.632 13.464 3.746z" />
    </svg>
  );
}

/**
 * Ícone oficial da Steam (pistão e engrenagem) em SVG vetorial.
 */
export function SteamIcon({ className = "h-4 w-4" }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="currentColor"
      aria-hidden="true"
      className={className}
    >
      <path d="M11.979 0C5.678 0 .511 4.86.022 11.037l6.432 2.658c.545-.371 1.203-.59 1.912-.59.063 0 .125.004.188.006l2.861-4.142V8.91c0-2.495 2.028-4.524 4.524-4.524 2.494 0 4.524 2.031 4.524 4.527s-2.03 4.525-4.524 4.525h-.105l-4.076 2.911c0 .052.004.105.004.159 0 1.875-1.515 3.396-3.39 3.396-1.635 0-3.016-1.173-3.331-2.727L.436 15.27C1.862 20.307 6.486 24 11.979 24c6.627 0 11.999-5.373 11.999-12S18.605 0 11.979 0zM7.54 18.21l-1.473-.61c.262.543.714.999 1.314 1.25 1.297.539 2.793-.076 3.332-1.375.263-.63.264-1.319.005-1.949s-.75-1.121-1.377-1.383c-.624-.26-1.29-.249-1.878-.03l1.523.63c.956.4 1.409 1.5 1.009 2.455-.397.957-1.497 1.41-2.455 1.012zm11.415-9.303c0-1.662-1.353-3.015-3.015-3.015-1.665 0-3.015 1.353-3.015 3.015 0 1.665 1.35 3.015 3.015 3.015 1.663 0 3.015-1.35 3.015-3.015zm-5.273-.005c0-1.252 1.013-2.266 2.265-2.266 1.249 0 2.266 1.014 2.266 2.266 0 1.251-1.017 2.265-2.266 2.265-1.253 0-2.265-1.014-2.265-2.265z" />
    </svg>
  );
}

/**
 * Ícone Xbox em SVG vetorial.
 */
export function XboxIcon({ className = "h-4 w-4" }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="currentColor"
      aria-hidden="true"
      className={className}
    >
      <path d="M4.102 21.033C6.211 22.881 8.977 24 12 24c3.026 0 5.789-1.119 7.902-2.967 1.877-1.912-4.316-8.709-7.902-11.417-3.582 2.708-9.779 9.505-7.898 11.417zm11.16-14.406c2.5 2.961 7.484 10.313 6.076 12.912C23.056 17.48 24 14.861 24 12c0-4.124-2.098-7.764-5.27-9.924-.97-.428-2.618.711-3.468 4.551zm-6.528 0C7.888 2.788 6.24 1.648 5.27 2.076 2.098 4.236 0 7.876 0 12c0 2.861.944 5.48 2.661 7.539-1.407-2.599 3.579-9.951 6.073-12.912zM12 3.735S9.751 1.984 7.826 1.564c-.404-.09-.772.078-.986.24C8.368.672 10.111 0 12 0c1.89 0 3.634.672 5.16 1.804-.214-.162-.582-.33-.986-.24C14.249 1.984 12 3.735 12 3.735z" />
    </svg>
  );
}

/**
 * Badge quadrada de plataforma (PSN / Steam / Xbox / Nintendo / Epic) igual à imagem de referência.
 */
export function PlatformLogoBadge({
  plataforma,
  size = "md",
  className,
}: {
  plataforma: string | null | undefined;
  size?: "sm" | "md" | "lg";
  className?: string;
}) {
  if (!plataforma) return null;

  const boxSize =
    size === "sm"
      ? "h-6 w-6 rounded-[5px]"
      : size === "lg"
        ? "h-8 w-8 rounded-md"
        : "h-7 w-7 rounded-[6px]";

  const iconSize =
    size === "sm" ? "h-3.5 w-3.5" : size === "lg" ? "h-5 w-5" : "h-4 w-4";

  if (plataforma === "PSN") {
    return (
      <span
        title="PlayStation (PSN)"
        className={cn(
          "inline-flex shrink-0 items-center justify-center border border-[#4ca3ff]/40 bg-[#0070d1] text-white shadow-md",
          boxSize,
          className,
        )}
      >
        <PlayStationIcon className={iconSize} />
      </span>
    );
  }

  if (plataforma === "Steam") {
    return (
      <span
        title="Steam"
        className={cn(
          "inline-flex shrink-0 items-center justify-center border border-white/25 bg-[#171d25]/95 text-white shadow-md backdrop-blur-sm",
          boxSize,
          className,
        )}
      >
        <SteamIcon className={iconSize} />
      </span>
    );
  }

  if (plataforma === "Xbox") {
    return (
      <span
        title="Xbox"
        className={cn(
          "inline-flex shrink-0 items-center justify-center border border-emerald-400/35 bg-[#107C10] text-white shadow-md",
          boxSize,
          className,
        )}
      >
        <XboxIcon className={iconSize} />
      </span>
    );
  }

  return (
    <span
      title={plataforma}
      className={cn(
        "inline-flex shrink-0 items-center justify-center rounded-md border border-white/15 bg-black/80 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider text-white shadow-md backdrop-blur-sm",
        className,
      )}
    >
      {plataforma}
    </span>
  );
}

/**
 * Badge de Jogo Platinado / 100% específica da plataforma (canto inferior direito da capa):
 * - PSN: Imagem oficial do Troféu de Platina do PS5 (`/ps5-platinum-trophy.webp`).
 * - Steam: Novo Troféu/Medalha 100% da Steam (estrela de 8 pontas vazada no centro + colunas aladas duplas + base trapezoidal em azul `#1a9fff` → `#1572da`, fiel ao `image.png`).
 */
export function PlatformPlatinumBadge({
  plataforma,
  className,
}: {
  plataforma: string | null | undefined;
  className?: string;
}) {
  if (plataforma === "Steam") {
    return (
      <span
        title="100% Conquistas na Steam (Jogo Perfeito)"
        className={cn(
          "inline-flex shrink-0 items-center justify-center drop-shadow-[0_2px_6px_rgba(0,0,0,0.9)]",
          className,
        )}
      >
        <svg
          viewBox="0 0 28 39"
          className="h-9 w-[26px]"
          fill="none"
          xmlns="http://www.w3.org/2000/svg"
        >
          <defs>
            <linearGradient
              id="steam2026Grad"
              x1="13.5"
              y1="2"
              x2="13.5"
              y2="34"
              gradientUnits="userSpaceOnUse"
            >
              <stop offset="0%" stopColor="#1A9FFF" />
              <stop offset="65%" stopColor="#1995F7" />
              <stop offset="100%" stopColor="#1572DA" />
            </linearGradient>
          </defs>

          {/* Estrela de 8 pontas (octagrama) com círculo vazado no centro */}
          <path
            fillRule="evenodd"
            clipRule="evenodd"
            d="M13.5 2.2L16.4 5.2H20.5V9.3L23.5 12.2L20.5 15.1V19.2H16.4L13.5 22.2L10.6 19.2H6.5V15.1L3.5 12.2L6.5 9.3V5.2H10.6L13.5 2.2ZM13.5 16.9C16.0957 16.9 18.2 14.7957 18.2 12.2C18.2 9.60426 16.0957 7.5 13.5 7.5C10.9043 7.5 8.8 9.60426 8.8 12.2C8.8 14.7957 10.9043 16.9 13.5 16.9Z"
            fill="url(#steam2026Grad)"
          />

          {/* Asa / Coluna Esquerda */}
          <path
            d="M6.8 23.2H10.7L12.1 24.5V29.6H9.4L6.8 23.2Z"
            fill="url(#steam2026Grad)"
          />

          {/* Asa / Coluna Direita */}
          <path
            d="M20.2 23.2H16.3L14.9 24.5V29.6H17.6L20.2 23.2Z"
            fill="url(#steam2026Grad)"
          />

          {/* Base / Pedestal Trapezoidal */}
          <path
            d="M7.6 31.2H19.4L20.8 33.8H6.2L7.6 31.2Z"
            fill="url(#steam2026Grad)"
          />
        </svg>
      </span>
    );
  }

  // Padrão / PSN: Imagem oficial do Troféu de Platina do PlayStation 5
  return (
    <span
      title="Platinado (Troféu de Platina)"
      className={cn(
        "inline-flex shrink-0 items-center justify-center drop-shadow-[0_3px_8px_rgba(0,0,0,0.95)]",
        className,
      )}
    >
      <img
        src="/ps5-platinum-trophy.webp"
        alt="Troféu de Platina"
        className="h-9 w-9 object-contain"
      />
    </span>
  );
}
