# Festa na rede doméstica

No Xbox, Menu abre a Central. Use ↑ no Início para trocar de perfil, View sobre um jogo para abrir a ficha e Y no Início ou na Biblioteca para buscar jogos. O histórico e as notas ficam no WebView. O tempo representa o intervalo até o retorno ao Bloom e pode incluir pausas. Os emuladores mantêm seus próprios saves.

O serviço opcional usa Node 22 e uma rede doméstica confiável. Defina BLOOM_IP com o IPv4 local (192.168.x.x), BLOOM_DATA com uma pasta privada fora do repositório e BLOOM_QR com o caminho do módulo vendor/QRCode de qrcode-terminal. Use a porta padrão 8197.

    node companion/prepare.cjs indice-original.cfg games.json indice-novo.cfg
    node companion/server.mjs
    node --test companion/*.test.mjs tests/web/*.cjs

Copie o índice gerado como BloomAvatars/Bloom.cfg no SSD. Guarde uma cópia do anterior. O aplicativo aceita até 4 MiB. A mesma pasta aceita music.wav e wallpaper.jpg opcionais.

O QR de convidado permite ver títulos, placar e votar por navegador. O QR de organização contém uma chave de controle da festa. Quem acessa o SSD ou troca de perfil pode vê-la. Evite compartilhar o índice e fotos da tela de organização. Para revogar, substitua a chave em BLOOM_DATA/host, regenere o índice e reinicie o serviço. A rede usa HTTP local. Não exponha a porta na internet.

Quem organiza pode dar 1, 2 ou 5 minutos à próxima votação ou deixá-la sem tempo. O servidor encerra no prazo, mesmo após reiniciar. Revanche sorteia novas chaves com os mesmos participantes do torneio encerrado. O histórico guarda os 50 campeões mais recentes em party.json e mostra dez no navegador. /screen mantém o formato lido pelo Xbox.

O monitor opcional lê health.json com checked em milissegundos, online, total e matches. Mostra uma comparação com o backup anterior e expira em dez minutos.

O catálogo do anfitrião permite enviar uma seleção à TV por dez minutos. Abra Festa e Placar e votação. Escolha o item marcado Do celular e confirme em Jogar. A seleção não inicia nenhum emulador automaticamente. O serviço só mantém a última sugestão em memória.

No Xbox, abra Sistema e ajustes e depois Bloom Doctor. Uma chamada aceita pelo sistema não garante que o jogo abriu. Use a ficha do jogo para relatar falhas e marcar o resultado dos testes. Em Minha coleção use RT para ver medalhas e recomendações.

Para examinar uma cópia privada da configuração, rode python3 tools/doctor.py CAMINHO. Com --stage PASTA_NOVA o utilitário guarda o original e uma proposta de restauração dos botões e eixos do primeiro controle. A configuração contém credenciais. Guarde os arquivos fora do repositório. A ferramenta não grava no console.

### Biblioteca no celular

A seleção da casa usa `art/index.json` dentro de BLOOM_DATA. Cada entrada contém `id` numérico positivo, `title` e `system` iguais aos do catálogo. Guarde a imagem em `art/<id>.webp`. Sem o pacote, a biblioteca abre com todos os jogos. Reinicie o serviço após atualizar o índice.

A seleção do anfitrião sobrevive ao reinício do serviço até completar dez minutos. O celular exibe a confirmação de envio. A abertura do jogo exige confirmação na TV.
