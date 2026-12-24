interface CurrencyFlagProps {
  currency: string;
  className?: string;
}

function ClipWrap({
  id,
  className,
  children,
}: {
  id: string;
  className: string;
  children: React.ReactNode;
}) {
  return (
    <svg
      viewBox="0 0 36 36"
      className={`${className} rounded-full shrink-0 ring-1 ring-black/10 dark:ring-white/15`}
      aria-hidden="true"
    >
      <defs>
        <clipPath id={id}>
          <circle cx="18" cy="18" r="18" />
        </clipPath>
      </defs>
      <g clipPath={`url(#${id})`}>{children}</g>
    </svg>
  );
}

export function CurrencyFlag({
  currency,
  className = 'w-9 h-9',
}: CurrencyFlagProps) {
  const cid = `flag-clip-${currency}`;

  switch (currency) {
    case 'USD':
      return (
        <ClipWrap id={cid} className={className}>
          <rect width="36" height="36" fill="#FFFFFF" />
          <rect y="0" width="36" height="2.77" fill="#B22234" />
          <rect y="5.54" width="36" height="2.77" fill="#B22234" />
          <rect y="11.08" width="36" height="2.77" fill="#B22234" />
          <rect y="16.62" width="36" height="2.77" fill="#B22234" />
          <rect y="22.15" width="36" height="2.77" fill="#B22234" />
          <rect y="27.69" width="36" height="2.77" fill="#B22234" />
          <rect y="33.23" width="36" height="2.77" fill="#B22234" />
          <rect width="17.5" height="19.4" fill="#3C3B6E" />
          <g fill="#FFFFFF">
            <circle cx="3.8" cy="4.2" r="0.95" />
            <circle cx="7.4" cy="4.2" r="0.95" />
            <circle cx="11.0" cy="4.2" r="0.95" />
            <circle cx="14.6" cy="4.2" r="0.95" />
            <circle cx="5.6" cy="7.1" r="0.95" />
            <circle cx="9.2" cy="7.1" r="0.95" />
            <circle cx="12.8" cy="7.1" r="0.95" />
            <circle cx="3.8" cy="10.0" r="0.95" />
            <circle cx="7.4" cy="10.0" r="0.95" />
            <circle cx="11.0" cy="10.0" r="0.95" />
            <circle cx="14.6" cy="10.0" r="0.95" />
            <circle cx="5.6" cy="12.9" r="0.95" />
            <circle cx="9.2" cy="12.9" r="0.95" />
            <circle cx="12.8" cy="12.9" r="0.95" />
            <circle cx="3.8" cy="15.8" r="0.95" />
            <circle cx="7.4" cy="15.8" r="0.95" />
            <circle cx="11.0" cy="15.8" r="0.95" />
            <circle cx="14.6" cy="15.8" r="0.95" />
          </g>
        </ClipWrap>
      );

    case 'SSP':
      return (
        <ClipWrap id={cid} className={className}>
          <rect width="36" height="10.5" y="0" fill="#111111" />
          <rect width="36" height="2.25" y="10.5" fill="#FFFFFF" />
          <rect width="36" height="10.5" y="12.75" fill="#DA121A" />
          <rect width="36" height="2.25" y="23.25" fill="#FFFFFF" />
          <rect width="36" height="10.5" y="25.5" fill="#078930" />
          <polygon points="0,0 18.5,18 0,36" fill="#0F47AF" />
          <polygon
            fill="#FCDD09"
            transform="translate(7.4, 18) rotate(-18) scale(1.05)"
            points="0,-5.4 1.32,-1.62 5.14,-1.67 2.02,0.64 3.17,4.37 0,2.1 -3.17,4.37 -2.02,0.64 -5.14,-1.67 -1.32,-1.62"
          />
        </ClipWrap>
      );

    case 'EGP':
      return (
        <ClipWrap id={cid} className={className}>
          <rect width="36" height="12" y="0" fill="#CE1126" />
          <rect width="36" height="12" y="12" fill="#FFFFFF" />
          <rect width="36" height="12" y="24" fill="#111111" />
          <g fill="#C09300" transform="translate(18, 18)">
            <path d="M0,-4.4 C0.6,-4.4 0.9,-3.9 0.9,-3.3 L0.7,-2.4 L3.5,-1.6 L3.1,2.2 L1.4,1.3 L1.5,3.2 L2.1,4.2 L-2.1,4.2 L-1.5,3.2 L-1.4,1.3 L-3.1,2.2 L-3.5,-1.6 L-0.7,-2.4 L-0.9,-3.3 C-0.9,-3.9 -0.6,-4.4 0,-4.4 Z" />
            <path
              d="M-0.75,-1.1 L0.75,-1.1 L0.75,1.5 L0,2.3 L-0.75,1.5 Z"
              fill="#FFFFFF"
              fillOpacity="0.65"
            />
          </g>
        </ClipWrap>
      );

    case 'SDG':
      return (
        <ClipWrap id={cid} className={className}>
          <rect width="36" height="12" y="0" fill="#D21034" />
          <rect width="36" height="12" y="12" fill="#FFFFFF" />
          <rect width="36" height="12" y="24" fill="#111111" />
          <polygon points="0,0 16.5,18 0,36" fill="#007229" />
        </ClipWrap>
      );

    case 'SAR':
      return (
        <ClipWrap id={cid} className={className}>
          <rect width="36" height="36" fill="#006C35" />
          <rect x="8" y="14" width="20" height="2.4" rx="1" fill="#FFFFFF" />
          <rect x="10" y="18.2" width="16" height="1.8" rx="0.9" fill="#FFFFFF" />
          <rect x="9" y="23.2" width="18" height="2" rx="1" fill="#FFFFFF" />
        </ClipWrap>
      );

    case 'AED':
      return (
        <ClipWrap id={cid} className={className}>
          <rect width="36" height="12" y="0" fill="#00732F" />
          <rect width="36" height="12" y="12" fill="#FFFFFF" />
          <rect width="36" height="12" y="24" fill="#111111" />
          <rect width="10.5" height="36" x="0" fill="#FF0000" />
        </ClipWrap>
      );

    case 'EUR':
      return (
        <ClipWrap id={cid} className={className}>
          <rect width="36" height="36" fill="#003399" />
          <g fill="#FFCC00" transform="translate(18,18)">
            <circle cy="-10" r="1.4" />
            <circle cx="5" cy="-8.66" r="1.4" />
            <circle cx="8.66" cy="-5" r="1.4" />
            <circle cx="10" r="1.4" />
            <circle cx="8.66" cy="5" r="1.4" />
            <circle cx="5" cy="8.66" r="1.4" />
            <circle cy="10" r="1.4" />
            <circle cx="-5" cy="8.66" r="1.4" />
            <circle cx="-8.66" cy="5" r="1.4" />
            <circle cx="-10" r="1.4" />
            <circle cx="-8.66" cy="-5" r="1.4" />
            <circle cx="-5" cy="-8.66" r="1.4" />
          </g>
        </ClipWrap>
      );

    case 'GBP':
      return (
        <ClipWrap id={cid} className={className}>
          <rect width="36" height="36" fill="#012169" />
          <path d="M0,0 L36,36 M36,0 L0,36" stroke="#FFFFFF" strokeWidth="6" />
          <path d="M0,0 L36,36 M36,0 L0,36" stroke="#C8102E" strokeWidth="3" />
          <path d="M18,0 V36 M0,18 H36" stroke="#FFFFFF" strokeWidth="9" />
          <path d="M18,0 V36 M0,18 H36" stroke="#C8102E" strokeWidth="5" />
        </ClipWrap>
      );

    case 'KWD':
      return (
        <ClipWrap id={cid} className={className}>
          <rect width="36" height="12" y="0" fill="#007A3D" />
          <rect width="36" height="12" y="12" fill="#FFFFFF" />
          <rect width="36" height="12" y="24" fill="#CE1126" />
          <polygon points="0,0 11,12 11,24 0,36" fill="#111111" />
        </ClipWrap>
      );

    case 'QAR':
      return (
        <ClipWrap id={cid} className={className}>
          <rect width="36" height="36" fill="#8A1538" />
          <polygon
            fill="#FFFFFF"
            points="0,0 11,0 14,3 11,6 14,9 11,12 14,15 11,18 14,21 11,24 14,27 11,30 14,33 11,36 0,36"
          />
        </ClipWrap>
      );

    case 'BHD':
      return (
        <ClipWrap id={cid} className={className}>
          <rect width="36" height="36" fill="#CE1126" />
          <polygon
            fill="#FFFFFF"
            points="0,0 11,0 16,3.6 11,7.2 16,10.8 11,14.4 16,18 11,21.6 16,25.2 11,28.8 16,32.4 11,36 0,36"
          />
        </ClipWrap>
      );

    case 'OMR':
      return (
        <ClipWrap id={cid} className={className}>
          <rect width="36" height="12" y="0" fill="#FFFFFF" />
          <rect width="36" height="12" y="12" fill="#DB161B" />
          <rect width="36" height="12" y="24" fill="#008000" />
          <rect width="10.5" height="36" fill="#DB161B" />
        </ClipWrap>
      );

    case 'JOD':
      return (
        <ClipWrap id={cid} className={className}>
          <rect width="36" height="12" y="0" fill="#111111" />
          <rect width="36" height="12" y="12" fill="#FFFFFF" />
          <rect width="36" height="12" y="24" fill="#007A3D" />
          <polygon points="0,0 17,18 0,36" fill="#CE1126" />
          <circle cx="6.2" cy="18" r="2.2" fill="#FFFFFF" />
        </ClipWrap>
      );

    case 'LYD':
      return (
        <ClipWrap id={cid} className={className}>
          <rect width="36" height="9" y="0" fill="#E70013" />
          <rect width="36" height="18" y="9" fill="#111111" />
          <rect width="36" height="9" y="27" fill="#239E46" />
          <circle cx="17" cy="18" r="4.5" fill="#FFFFFF" />
          <circle cx="18.3" cy="18" r="3.7" fill="#111111" />
          <circle cx="21.5" cy="18" r="1.3" fill="#FFFFFF" />
        </ClipWrap>
      );

    case 'TND':
      return (
        <ClipWrap id={cid} className={className}>
          <rect width="36" height="36" fill="#E70013" />
          <circle cx="18" cy="18" r="8.5" fill="#FFFFFF" />
          <circle cx="18.6" cy="18" r="5" fill="#E70013" />
          <circle cx="19.9" cy="18" r="4" fill="#FFFFFF" />
          <circle cx="21" cy="18" r="1.6" fill="#E70013" />
        </ClipWrap>
      );

    case 'MAD':
      return (
        <ClipWrap id={cid} className={className}>
          <rect width="36" height="36" fill="#C1272D" />
          <polygon
            fill="none"
            stroke="#006233"
            strokeWidth="2"
            transform="translate(18,18)"
            points="0,-7.5 4.4,6 -7.1,-2.3 7.1,-2.3 -4.4,6"
          />
        </ClipWrap>
      );

    case 'IQD':
      return (
        <ClipWrap id={cid} className={className}>
          <rect width="36" height="12" y="0" fill="#CE1126" />
          <rect width="36" height="12" y="12" fill="#FFFFFF" />
          <rect width="36" height="12" y="24" fill="#111111" />
          <rect x="10" y="16.4" width="16" height="3.2" rx="1" fill="#007A3D" />
        </ClipWrap>
      );

    case 'LBP':
      return (
        <ClipWrap id={cid} className={className}>
          <rect width="36" height="9" y="0" fill="#EE161F" />
          <rect width="36" height="18" y="9" fill="#FFFFFF" />
          <rect width="36" height="9" y="27" fill="#EE161F" />
          <polygon points="18,11 11.5,22 24.5,22" fill="#00A850" />
          <rect x="17" y="21.5" width="2" height="3" fill="#00A850" />
        </ClipWrap>
      );

    case 'TRY':
      return (
        <ClipWrap id={cid} className={className}>
          <rect width="36" height="36" fill="#E30A17" />
          <circle cx="15.5" cy="18" r="7.5" fill="#FFFFFF" />
          <circle cx="17.6" cy="18" r="6" fill="#E30A17" />
          <polygon
            fill="#FFFFFF"
            transform="translate(24,18) rotate(-18)"
            points="0,-3.2 0.9,-1 3.1,-1 1.3,0.4 2,2.6 0,1.2 -2,2.6 -1.3,0.4 -3.1,-1 -0.9,-1"
          />
        </ClipWrap>
      );

    case 'CHF':
      return (
        <ClipWrap id={cid} className={className}>
          <rect width="36" height="36" fill="#DA291C" />
          <rect x="14.5" y="8" width="7" height="20" fill="#FFFFFF" />
          <rect x="8" y="14.5" width="20" height="7" fill="#FFFFFF" />
        </ClipWrap>
      );

    case 'CAD':
      return (
        <ClipWrap id={cid} className={className}>
          <rect width="36" height="36" fill="#FFFFFF" />
          <rect width="9" height="36" x="0" fill="#FF0000" />
          <rect width="9" height="36" x="27" fill="#FF0000" />
          <polygon
            fill="#FF0000"
            points="18,9.5 19.6,14 23,13 21.5,16.5 24,18 20.5,20 20.8,22 18.6,21.5 18.6,25.5 17.4,25.5 17.4,21.5 15.2,22 15.5,20 12,18 14.5,16.5 13,13 16.4,14"
          />
        </ClipWrap>
      );

    case 'AUD':
      return (
        <ClipWrap id={cid} className={className}>
          <rect width="36" height="36" fill="#00008B" />
          <path d="M0,0 L18,18 M18,0 L0,18" stroke="#FFFFFF" strokeWidth="3.2" />
          <path d="M9,0 V18 M0,9 H18" stroke="#FFFFFF" strokeWidth="5" />
          <path d="M9,0 V18 M0,9 H18" stroke="#FF0000" strokeWidth="2.8" />
          <circle cx="27" cy="11" r="1.4" fill="#FFFFFF" />
          <circle cx="23" cy="19" r="1.4" fill="#FFFFFF" />
          <circle cx="30" cy="21" r="1.4" fill="#FFFFFF" />
          <circle cx="26" cy="27" r="1.6" fill="#FFFFFF" />
          <circle cx="10" cy="27" r="2.2" fill="#FFFFFF" />
        </ClipWrap>
      );

    case 'JPY':
      return (
        <ClipWrap id={cid} className={className}>
          <rect width="36" height="36" fill="#FFFFFF" />
          <circle cx="18" cy="18" r="8.5" fill="#BC002D" />
        </ClipWrap>
      );

    case 'CNY':
      return (
        <ClipWrap id={cid} className={className}>
          <rect width="36" height="36" fill="#DE2910" />
          <polygon
            fill="#FFDE00"
            transform="translate(10.5,11)"
            points="0,-5 1.4,-1.5 5,-1.5 2,0.8 3.2,4.4 0,2.2 -3.2,4.4 -2,0.8 -5,-1.5 -1.4,-1.5"
          />
          <circle cx="18" cy="7" r="1.3" fill="#FFDE00" />
          <circle cx="20.5" cy="10.5" r="1.3" fill="#FFDE00" />
          <circle cx="20" cy="15" r="1.3" fill="#FFDE00" />
          <circle cx="17.2" cy="17.8" r="1.3" fill="#FFDE00" />
        </ClipWrap>
      );

    case 'INR':
      return (
        <ClipWrap id={cid} className={className}>
          <rect width="36" height="12" y="0" fill="#FF9933" />
          <rect width="36" height="12" y="12" fill="#FFFFFF" />
          <rect width="36" height="12" y="24" fill="#138808" />
          <circle cx="18" cy="18" r="4.2" fill="none" stroke="#000080" strokeWidth="1.2" />
          <circle cx="18" cy="18" r="1.2" fill="#000080" />
        </ClipWrap>
      );

    case 'ZAR':
      return (
        <ClipWrap id={cid} className={className}>
          <rect width="36" height="18" y="0" fill="#E03C31" />
          <rect width="36" height="18" y="18" fill="#001489" />
          <path d="M0,0 L18,18 L0,36" fill="#111111" stroke="#FFB81C" strokeWidth="2.5" />
          <path d="M0,0 L18,18 H36 M0,36 L18,18" fill="none" stroke="#FFFFFF" strokeWidth="9" />
          <path d="M0,0 L18,18 H36 M0,36 L18,18" fill="none" stroke="#007749" strokeWidth="5.5" />
        </ClipWrap>
      );

    case 'KES':
      return (
        <ClipWrap id={cid} className={className}>
          <rect width="36" height="10.5" y="0" fill="#111111" />
          <rect width="36" height="2" y="10.5" fill="#FFFFFF" />
          <rect width="36" height="11" y="12.5" fill="#BB0000" />
          <rect width="36" height="2" y="23.5" fill="#FFFFFF" />
          <rect width="36" height="10.5" y="25.5" fill="#006600" />
          <ellipse cx="18" cy="18" rx="4.2" ry="7.8" fill="#BB0000" stroke="#FFFFFF" strokeWidth="1" />
          <rect x="17.2" y="10.5" width="1.6" height="15" fill="#111111" />
        </ClipWrap>
      );

    case 'UGX':
      return (
        <ClipWrap id={cid} className={className}>
          <rect width="36" height="6" y="0" fill="#111111" />
          <rect width="36" height="6" y="6" fill="#FCDC04" />
          <rect width="36" height="6" y="12" fill="#D90000" />
          <rect width="36" height="6" y="18" fill="#111111" />
          <rect width="36" height="6" y="24" fill="#FCDC04" />
          <rect width="36" height="6" y="30" fill="#D90000" />
          <circle cx="18" cy="18" r="6" fill="#FFFFFF" />
          <circle cx="18" cy="18" r="2.2" fill="#111111" />
        </ClipWrap>
      );

    case 'ETB':
      return (
        <ClipWrap id={cid} className={className}>
          <rect width="36" height="12" y="0" fill="#078930" />
          <rect width="36" height="12" y="12" fill="#FCDD09" />
          <rect width="36" height="12" y="24" fill="#DA121A" />
          <circle cx="18" cy="18" r="7" fill="#0F47AF" />
          <polygon
            fill="none"
            stroke="#FCDD09"
            strokeWidth="1.4"
            transform="translate(18,18)"
            points="0,-4.8 2.8,3.9 -4.6,-1.5 4.6,-1.5 -2.8,3.9"
          />
        </ClipWrap>
      );

    case 'NGN':
      return (
        <ClipWrap id={cid} className={className}>
          <rect width="12" height="36" x="0" fill="#008751" />
          <rect width="12" height="36" x="12" fill="#FFFFFF" />
          <rect width="12" height="36" x="24" fill="#008751" />
        </ClipWrap>
      );

    case 'BRL':
      return (
        <ClipWrap id={cid} className={className}>
          <rect width="36" height="36" fill="#009B3A" />
          <polygon points="18,6 31,18 18,30 5,18" fill="#FEDF00" />
          <circle cx="18" cy="18" r="6.2" fill="#002776" />
          <path d="M12,17.5 Q18,15.5 24,18.5" stroke="#FFFFFF" strokeWidth="1.6" fill="none" />
        </ClipWrap>
      );

    case 'RUB':
      return (
        <ClipWrap id={cid} className={className}>
          <rect width="36" height="12" y="0" fill="#FFFFFF" />
          <rect width="36" height="12" y="12" fill="#0039A6" />
          <rect width="36" height="12" y="24" fill="#D52B1E" />
        </ClipWrap>
      );

    default:
      return (
        <div
          className={`${className} rounded-full shrink-0 flex items-center justify-center text-[10px] font-bold bg-[#0B4F3F] text-white ring-1 ring-black/10`}
          aria-hidden="true"
        >
          {currency.slice(0, 3)}
        </div>
      );
  }
}
