using System;

namespace RetroHub.Core
{
    /// <summary>
    /// Saves próprios de quem não é o dono, por uma configuração extra do RetroArch.
    /// A nuvem fica desligada nela: o RetroArch sincronizaria a pasta do convidado por cima dos saves do dono.
    /// Salvar ao sair também, para a configuração do dono não herdar estas pastas.
    /// </summary>
    public static class PlayerSaves
    {
        public const string Folder = "BloomSaves";
        public const string ConfigFile = "retroarch.cfg";
        public static readonly string[] Guests = { "Ronaldo", "Gustavo", "Festa" };
        // Sem estas pastas o RetroArch volta calado para a pasta padrão, que é a do dono.
        public static readonly string[] Required = { "saves", "states" };

        public static bool HasOwn(string player) => Array.IndexOf(Guests, player) >= 0;

        public static string Config(string home) =>
            "savefile_directory = \"" + home + "\\saves\"\n" +
            "savestate_directory = \"" + home + "\\states\"\n" +
            "savefiles_in_content_dir = \"false\"\n" +
            "savestates_in_content_dir = \"false\"\n" +
            "cloud_sync_enable = \"false\"\n" +
            "config_save_on_exit = \"false\"\n" +
            "cheevos_enable = \"false\"\n";
    }
}
