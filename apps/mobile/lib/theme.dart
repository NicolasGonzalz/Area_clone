import 'package:flutter/material.dart';

/// Couleurs de l'application, reprises de apps/web/src/shared/styles/tokens.css pour que le web et le mobile
/// se ressemblent. Deux jeux : clair et sombre. Contrastes vérifiés par le web pour le WCAG AA.
/// Un écran les lit avec `context.colors.primary`, etc.
@immutable
class AreaColors extends ThemeExtension<AreaColors> {
  const AreaColors({
    required this.background,
    required this.surface,
    required this.text,
    required this.textInverse,
    required this.textMuted,
    required this.border,
    required this.borderField,
    required this.primary,
    required this.primarySoft,
    required this.success,
    required this.successSoft,
    required this.error,
    required this.errorSoft,
  });

  final Color background; // --color-bg
  final Color surface; // --color-surface
  final Color text; // --color-text
  final Color textInverse; // --color-text-inverse (texte sur fond primary)
  final Color textMuted; // --color-muted
  final Color border; // --color-border (cartes, séparateurs)
  final Color borderField; // --color-border-field (champs, interrupteur éteint)
  final Color primary; // --color-primary
  final Color primarySoft; // --color-primary-soft
  final Color success; // --color-success
  final Color successSoft; // --color-success-soft
  final Color error; // --color-danger
  final Color errorSoft; // --color-danger-soft

  static const light = AreaColors(
    background: Color(0xFFF3F4F6),
    surface: Color(0xFFFFFFFF),
    text: Color(0xFF111318),
    textInverse: Color(0xFFFFFFFF),
    textMuted: Color(0xFF5F6673),
    border: Color(0xFFD0D5DD),
    borderField: Color(0xFF858C99),
    primary: Color(0xFF2F56E3),
    primarySoft: Color(0xFFE6ECFD),
    success: Color(0xFF1E7B45),
    successSoft: Color(0xFFE3F4EA),
    error: Color(0xFFC62828),
    errorSoft: Color(0xFFFDECEA),
  );

  static const dark = AreaColors(
    background: Color(0xFF0F1115),
    surface: Color(0xFF181B21),
    text: Color(0xFFE8EAED),
    textInverse: Color(0xFF0F1115),
    textMuted: Color(0xFFA3AAB6),
    border: Color(0xFF343A45),
    borderField: Color(0xFF7A8290),
    primary: Color(0xFF8AA4FF),
    primarySoft: Color(0xFF1F2A4A),
    success: Color(0xFF5FD39A),
    successSoft: Color(0xFF11291C),
    error: Color(0xFFFF8A80),
    errorSoft: Color(0xFF3B1717),
  );

  @override
  AreaColors copyWith() => this;

  @override
  AreaColors lerp(AreaColors? other, double t) => t < 0.5 || other == null ? this : other;
}

extension AreaColorsOf on BuildContext {
  AreaColors get colors => Theme.of(this).extension<AreaColors>()!;
}

/// Police des titres sur le web (--font-title).
const titleFont = 'Space Grotesk';

/// Arrondis du web : --radius-sm, --radius-md, --radius-lg.
const radiusSm = 10.0;
const radiusMd = 14.0;
const radiusLg = 20.0;

/// Hauteur des champs et des boutons sur le web (--field-height : 3.25rem).
const fieldHeight = 52.0;

/// Style d'un titre de page, comme le h1 du web.
TextStyle titleStyle(BuildContext context, {double size = 32}) => TextStyle(
  fontFamily: titleFont,
  fontSize: size,
  height: 1.1,
  fontWeight: FontWeight.w700,
  color: context.colors.text,
);

/// Thème Material : les widgets standards (champs, boutons, interrupteurs…) prennent le style du web.
ThemeData areaTheme(Brightness brightness) {
  final c = brightness == Brightness.dark ? AreaColors.dark : AreaColors.light;
  final rounded = RoundedRectangleBorder(borderRadius: BorderRadius.circular(radiusMd));
  OutlineInputBorder fieldBorder(Color color, [double width = 1]) => OutlineInputBorder(
    borderRadius: BorderRadius.circular(radiusMd),
    borderSide: BorderSide(color: color, width: width),
  );
  const buttonText = TextStyle(fontFamily: 'Inter', fontSize: 16, fontWeight: FontWeight.w700);

  return ThemeData(
    brightness: brightness,
    fontFamily: 'Inter', // --font-body
    extensions: [c],
    colorScheme: ColorScheme.fromSeed(
      seedColor: c.primary,
      brightness: brightness,
      primary: c.primary,
      onPrimary: c.textInverse,
      surface: c.surface,
      onSurface: c.text,
      onSurfaceVariant: c.textMuted,
      error: c.error,
      outline: c.borderField,
      outlineVariant: c.border,
    ),
    scaffoldBackgroundColor: c.background,
    dividerColor: c.border,
    dividerTheme: DividerThemeData(color: c.border),
    appBarTheme: AppBarTheme(
      backgroundColor: c.background,
      foregroundColor: c.text,
      surfaceTintColor: Colors.transparent,
      elevation: 0,
      scrolledUnderElevation: 0,
      titleTextStyle: TextStyle(fontFamily: titleFont, fontSize: 22, fontWeight: FontWeight.w700, color: c.text),
    ),
    inputDecorationTheme: InputDecorationTheme(
      filled: true,
      fillColor: c.surface,
      contentPadding: const EdgeInsets.symmetric(horizontal: 16, vertical: 15),
      hintStyle: TextStyle(color: c.textMuted),
      helperStyle: TextStyle(color: c.textMuted, fontSize: 14),
      errorStyle: TextStyle(color: c.error, fontSize: 14),
      border: fieldBorder(c.borderField),
      enabledBorder: fieldBorder(c.borderField),
      // Bordure plus épaisse au focus : on voit toujours quel champ est actif (WCAG 2.4.7).
      focusedBorder: fieldBorder(c.primary, 2),
      errorBorder: fieldBorder(c.error),
      focusedErrorBorder: fieldBorder(c.error, 2),
    ),
    filledButtonTheme: FilledButtonThemeData(
      style: FilledButton.styleFrom(
        minimumSize: const Size.fromHeight(fieldHeight),
        backgroundColor: c.primary,
        foregroundColor: c.textInverse,
        textStyle: buttonText,
        shape: rounded,
      ),
    ),
    outlinedButtonTheme: OutlinedButtonThemeData(
      style: OutlinedButton.styleFrom(
        minimumSize: const Size.fromHeight(fieldHeight),
        backgroundColor: c.surface,
        foregroundColor: c.text,
        side: BorderSide(color: c.border),
        textStyle: buttonText,
        shape: rounded,
      ),
    ),
    textButtonTheme: TextButtonThemeData(
      style: TextButton.styleFrom(
        foregroundColor: c.primary,
        minimumSize: const Size(48, 48),
        textStyle: const TextStyle(fontFamily: 'Inter', fontSize: 15, fontWeight: FontWeight.w600),
      ),
    ),
    // Sélecteur FR / EN et thème : comme le SegmentedControl du web.
    segmentedButtonTheme: SegmentedButtonThemeData(
      style: ButtonStyle(
        backgroundColor: WidgetStateProperty.resolveWith((s) => s.contains(WidgetState.selected) ? c.text : c.surface),
        foregroundColor: WidgetStateProperty.resolveWith(
          (s) => s.contains(WidgetState.selected) ? c.background : c.textMuted,
        ),
        side: WidgetStatePropertyAll(BorderSide(color: c.border)),
        shape: WidgetStatePropertyAll(RoundedRectangleBorder(borderRadius: BorderRadius.circular(radiusSm))),
        textStyle: const WidgetStatePropertyAll(TextStyle(fontFamily: 'Inter', fontWeight: FontWeight.w600)),
        minimumSize: const WidgetStatePropertyAll(Size(48, 48)),
      ),
    ),
    // Interrupteur : comme le Switch du web (piste primary quand activé, grise sinon, pastille blanche).
    switchTheme: SwitchThemeData(
      thumbColor: WidgetStatePropertyAll(c.surface),
      trackColor: WidgetStateProperty.resolveWith((s) => s.contains(WidgetState.selected) ? c.primary : c.borderField),
      trackOutlineColor: const WidgetStatePropertyAll(Colors.transparent),
      thumbIcon: const WidgetStatePropertyAll(null),
    ),
    checkboxTheme: CheckboxThemeData(
      fillColor: WidgetStateProperty.resolveWith(
        (s) => s.contains(WidgetState.selected) ? c.primary : Colors.transparent,
      ),
      checkColor: WidgetStatePropertyAll(c.textInverse),
      side: BorderSide(color: c.borderField, width: 1.5),
      shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(4)),
    ),
    navigationBarTheme: NavigationBarThemeData(
      backgroundColor: c.surface,
      indicatorColor: c.primarySoft,
      surfaceTintColor: Colors.transparent,
      iconTheme: WidgetStateProperty.resolveWith(
        (s) => IconThemeData(color: s.contains(WidgetState.selected) ? c.primary : c.textMuted),
      ),
      labelTextStyle: WidgetStateProperty.resolveWith(
        (s) => TextStyle(
          fontFamily: 'Inter',
          fontSize: 13,
          fontWeight: s.contains(WidgetState.selected) ? FontWeight.w700 : FontWeight.w500,
          color: s.contains(WidgetState.selected) ? c.text : c.textMuted,
        ),
      ),
    ),
    cardTheme: CardThemeData(
      color: c.surface,
      surfaceTintColor: Colors.transparent,
      elevation: 0,
      margin: EdgeInsets.zero,
      shape: RoundedRectangleBorder(
        borderRadius: BorderRadius.circular(radiusLg),
        side: BorderSide(color: c.border),
      ),
    ),
    dialogTheme: DialogThemeData(
      backgroundColor: c.surface,
      surfaceTintColor: Colors.transparent,
      shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(radiusLg)),
      titleTextStyle: TextStyle(fontFamily: titleFont, fontSize: 22, fontWeight: FontWeight.w700, color: c.text),
    ),
    expansionTileTheme: ExpansionTileThemeData(
      shape: const Border(),
      collapsedShape: const Border(),
      iconColor: c.textMuted,
      collapsedIconColor: c.textMuted,
    ),
    listTileTheme: ListTileThemeData(iconColor: c.textMuted, textColor: c.text),
    progressIndicatorTheme: ProgressIndicatorThemeData(color: c.primary),
  );
}
