import 'package:flutter/material.dart';
import 'package:flutter_svg/flutter_svg.dart';

import '../theme.dart';

// Mêmes dessins que le web : apps/web/src/shared/ui/Logo.tsx et features/auth/components/ProviderButtons.tsx.

const _logoSvg = '''
<svg viewBox="0 0 24 24" fill="none" stroke="#000" stroke-width="2.2" stroke-linecap="round">
  <circle cx="6" cy="6" r="2.5"/><circle cx="18" cy="18" r="2.5"/><path d="M8.5 7.5 L15.5 16.5"/>
</svg>''';

const _googleSvg = '''
<svg viewBox="0 0 24 24">
  <path fill="#4285F4" d="M23.49 12.27c0-.79-.07-1.54-.19-2.27H12v4.51h6.47c-.29 1.48-1.14 2.73-2.4 3.58v3h3.86c2.26-2.09 3.56-5.17 3.56-8.82Z"/>
  <path fill="#34A853" d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.86-3c-1.08.72-2.45 1.16-4.07 1.16-3.13 0-5.78-2.11-6.73-4.96H1.29v3.09C3.26 21.3 7.31 24 12 24Z"/>
  <path fill="#FBBC05" d="M5.27 14.29c-.25-.72-.38-1.49-.38-2.29s.14-1.57.38-2.29V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.98-3.09Z"/>
  <path fill="#EA4335" d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.98 3.09C6.22 6.86 8.87 4.75 12 4.75Z"/>
</svg>''';

// Logo GitHub : octicon « mark-github » de primer/octicons (licence MIT).
const _githubSvg = '''
<svg viewBox="0 0 16 16"><path fill="#000" d="M6.766 11.328c-2.063-.25-3.516-1.734-3.516-3.656 0-.781.281-1.625.75-2.188-.203-.515-.172-1.609.063-2.062.625-.078 1.468.25 1.968.703.594-.187 1.219-.281 1.985-.281.765 0 1.39.094 1.953.265.484-.437 1.344-.765 1.969-.687.218.422.25 1.515.046 2.047.5.593.766 1.39.766 2.203 0 1.922-1.453 3.375-3.547 3.64.531.344.89 1.094.89 1.954v1.625c0 .468.391.734.86.547C13.781 14.359 16 11.53 16 8.03 16 3.61 12.406 0 7.984 0 3.563 0 0 3.61 0 8.031a7.88 7.88 0 0 0 5.172 7.422c.422.156.828-.125.828-.547v-1.25c-.219.094-.5.156-.75.156-1.031 0-1.64-.562-2.078-1.609-.172-.422-.36-.672-.719-.719-.187-.015-.25-.093-.25-.187 0-.188.313-.328.625-.328.453 0 .844.281 1.25.86.313.452.64.655 1.031.655s.641-.14 1-.5c.266-.265.47-.5.657-.656"/></svg>''';

/// Logo AREA : pictogramme dans un carré arrondi bleu, puis le nom en Space Grotesk.
class AreaLogo extends StatelessWidget {
  const AreaLogo({super.key});

  @override
  Widget build(BuildContext context) {
    final colors = context.colors;
    return Row(
      mainAxisSize: MainAxisSize.min,
      children: [
        ExcludeSemantics(
          // décoratif : le nom « AREA » est écrit à côté
          child: Container(
            width: 44,
            height: 44,
            decoration: BoxDecoration(color: colors.primary, borderRadius: BorderRadius.circular(radiusMd)),
            alignment: Alignment.center,
            child: SvgPicture.string(
              _logoSvg,
              width: 22,
              height: 22,
              colorFilter: ColorFilter.mode(colors.textInverse, BlendMode.srcIn),
            ),
          ),
        ),
        const SizedBox(width: 12),
        Text('AREA', style: titleStyle(context, size: 24)),
      ],
    );
  }
}

enum Provider { google, github }

/// Icône d'un fournisseur de connexion. Décorative : le nom est écrit sur le bouton.
class ProviderIcon extends StatelessWidget {
  const ProviderIcon(this.provider, {super.key});

  final Provider provider;

  @override
  Widget build(BuildContext context) {
    return ExcludeSemantics(
      child: switch (provider) {
        Provider.google => SvgPicture.string(_googleSvg, width: 20, height: 20),
        Provider.github => SvgPicture.string(
            _githubSvg,
            width: 20,
            height: 20,
            colorFilter: ColorFilter.mode(context.colors.text, BlendMode.srcIn),
          ),
      },
    );
  }
}
