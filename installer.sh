#!/bin/sh
# Silencio sur Linux (Mint, Ubuntu, Debian…) ou Mac. À lancer UNE fois, depuis un terminal :
#
#   git clone https://github.com/Laloyl-gif/Silencio.git ~/Silencio && sh ~/Silencio/installer.sh
#
# Crée l'icône « Silencio » (menu des applications et bureau). Chaque lancement met Silencio à jour (git), comme
# sur Windows. Option : lancer Silencio au démarrage de l'ordinateur (sans ouvrir de fenêtre).
cd "$(dirname "$0")" || exit 1
ICI="$(pwd)"

if [ "$(uname)" = "Darwin" ]; then
  chmod +x lancer.sh
  printf '#!/bin/sh\nexec "%s/lancer.sh"\n' "$ICI" > "$HOME/Desktop/Silencio.command"
  chmod +x "$HOME/Desktop/Silencio.command"
  echo "Silencio.command est sur le bureau : double-cliquez dessus pour lancer Silencio."
  exit 0
fi

# Python 3 et git (déjà là sur Linux Mint, d'habitude)
manque=""
command -v python3 >/dev/null 2>&1 || manque="$manque python3"
command -v git >/dev/null 2>&1 || manque="$manque git"
if [ -n "$manque" ]; then
  if command -v apt-get >/dev/null 2>&1; then
    echo "Installation de :$manque (votre mot de passe va être demandé)"
    sudo apt-get install -y $manque || { echo "Installation impossible. Installez$manque puis relancez ce script."; exit 1; }
  else
    echo "Installez d'abord :$manque, puis relancez ce script."; exit 1
  fi
fi

chmod +x lancer.sh
mkdir -p donnees

ENTREE="[Desktop Entry]
Type=Application
Name=Silencio
GenericName=Journal de films
Comment=Ton journal de films et de séries
Exec=\"$ICI/lancer.sh\"
Icon=$ICI/web/icone-512.png
Terminal=false
Categories=AudioVideo;Video;
StartupWMClass=Silencio
StartupNotify=true"

# menu des applications
APPS="${XDG_DATA_HOME:-$HOME/.local/share}/applications"
mkdir -p "$APPS"
printf '%s\n' "$ENTREE" > "$APPS/silencio.desktop"
chmod +x "$APPS/silencio.desktop"
command -v update-desktop-database >/dev/null 2>&1 && update-desktop-database "$APPS" 2>/dev/null

# bureau (Mint : l'icône est marquée « de confiance » pour se lancer d'un double-clic)
BUREAU="$(xdg-user-dir DESKTOP 2>/dev/null)"
[ -d "$BUREAU" ] || BUREAU="$HOME/Bureau"
[ -d "$BUREAU" ] || BUREAU="$HOME/Desktop"
if [ -d "$BUREAU" ]; then
  printf '%s\n' "$ENTREE" > "$BUREAU/silencio.desktop"
  chmod +x "$BUREAU/silencio.desktop"
  command -v gio >/dev/null 2>&1 && gio set "$BUREAU/silencio.desktop" metadata::trusted true 2>/dev/null
fi

# au démarrage de l'ordinateur (facultatif) : Silencio tourne en fond, l'icône ouvre alors la fenêtre tout de suite
printf "Lancer Silencio au démarrage de l'ordinateur (en fond, sans fenêtre) ? [o/N] "
read -r rep
AUTO="${XDG_CONFIG_HOME:-$HOME/.config}/autostart"
if [ "$rep" = "o" ] || [ "$rep" = "O" ]; then
  mkdir -p "$AUTO"
  printf '%s\nX-GNOME-Autostart-enabled=true\n' "$(printf '%s' "$ENTREE" | sed "s|^Exec=.*|Exec=env SILENCIO_SANS_NAVIGATEUR=1 \"$ICI/lancer.sh\" --serveur-seul|")" > "$AUTO/silencio.desktop"
  echo "Silencio se lancera au démarrage."
else
  rm -f "$AUTO/silencio.desktop"
fi

echo ""
echo "C'est prêt : « Silencio » est dans le menu des applications et sur le bureau."
echo "Astuce : avec Chromium ou Google Chrome installé, Silencio s'ouvre dans sa propre fenêtre."
