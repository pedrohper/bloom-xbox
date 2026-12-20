# Festa na rede doméstica

No Xbox, Menu abre a Central. Use ↑ no Início para trocar de perfil, View sobre um jogo para abrir a ficha e Y no Início ou na Biblioteca para buscar jogos. O histórico e as notas ficam no WebView. O tempo representa o intervalo até o retorno ao Bloom e pode incluir pausas. Os emuladores mantêm seus próprios saves.

O serviço opcional usa Node 22 e uma rede doméstica confiável. Defina BLOOM_IP com o IPv4 local (192.168.x.x), BLOOM_DATA com uma pasta privada fora do repositório e BLOOM_QR com o caminho do módulo vendor/QRCode de qrcode-terminal. Use a porta padrão 8197.

    node companion/prepare.cjs indice-original.cfg games.json indice-novo.cfg
    node companion/server.mjs
    node --test companion/*.test.mjs tests/web/*.cjs

Copie o índice gerado como BloomAvatars/Bloom.cfg no SSD. Guarde uma cópia do anterior. O aplicativo aceita até 4 MiB. A mesma pasta aceita music.wav e wallpaper.jpg opcionais.

## Uma sala da casa

O QR da TV abre o placar em modo de consulta. Para organizar, abra o arquivo privado `organizar.svg` gerado em `BLOOM_DATA` e leia o QR com o celular responsável. O índice do SSD contém somente o QR público. A nova versão exige uma chave própria em `pairing-key`. O arquivo antigo `host` pode ter sido copiado para o SSD e deixa de dar acesso. Preserve a pasta anterior antes de atualizar. O gerador prepara os novos arquivos em uma pasta privada e não precisa de saves.

A chave de pareamento é trocada por uma sessão na aba. A chave não é gravada pelo cliente no armazenamento do navegador. São permitidas até oito sessões de 12 horas. **Desconectar organizadores** revoga todas as sessões. Para invalidar um QR de pareamento exposto, substitua a chave, gere outro QR privado e reinicie o serviço. A rede usa HTTP sem cifragem. Restrinja o serviço à rede doméstica confiável e não exponha a porta na internet.

1. Em **Convidar e organizar**, copie o link de convidado. O convite dura 12 horas. Cada navegador tem uma identidade privada para reconectar pelo link. Trocar o convite invalida os anteriores. Remover um participante troca o link de entrada e mantém os demais participantes já conectados. Em uma tela compartilhada, pessoas diferentes devem usar perfis de navegador separados. O anfitrião também pode cadastrar jogadores locais.
2. A sala recebe até 16 pessoas. A votação pode ter prazo absoluto ou ficar aberta até o encerramento manual. O sorteio entre os líderes coloca o resultado na fila. O anfitrião pode reorganizar até 24 jogos e sugerir o primeiro na TV por dez minutos. Na Festa, o Xbox protege os saves pessoais e permite consultar as fichas.
3. Para jogar em outro aparelho, confirme a troca no celular com o serviço conectado. Aguarde a confirmação do destino na sala. Abra o título manualmente no console. O servidor mantém o mesmo identificador da sala, o placar e a chave do torneio mesmo com o Bloom fechado. A troca não transfere saves, controles ou o processo do jogo.
4. Registre uma vitória livre ou o vencedor do confronto. **Desfazer** vale para o resultado mais recente. Uma correção altera o identificador do confronto. O serviço rejeita resultados de uma chave antiga. Em caso de falha, confira o placar antes de reenviar o rascunho na mesma aba. O mesmo identificador de envio não soma outro ponto. Até 10.000 comandos de resultado distintos por sala, incluindo os desfeitos.
5. **Encerrar sala** arquiva o placar e invalida os convites. A nova sala ganha outro identificador. Só quem organiza consulta as 20 salas encerradas mais recentes, com até 100 resultados por sala. A sala aberta exibe até 50 resultados recentes e dez campeões. A revanche sorteia uma nova chave com os participantes do torneio anterior.

## Armazenamento e compatibilidade

Execute uma instância por pasta. A primeira inicialização adiciona os campos de sala ao `party.json` anterior. A troca de arquivo ocorre após gravar e sincronizar a cópia temporária. Se a gravação falhar, o cliente recebe 503 e o placar anterior continua disponível. O arquivo contém dados privados da sala. Um JSON inválido impede a inicialização para evitar perda de histórico.

O cliente atual e o servidor devem ser atualizados juntos. O estado de leitura em `/screen` mantém os campos de placar e a seleção temporária e adiciona `room`. Ele omite credenciais, catálogo, salas anteriores e o monitor privado de backup. Para manter a compatibilidade, a interface da TV ainda lê o formato anterior. Em `/action`, os comandos usam o ID da sala, a revisão e o identificador único de envio. Os votos referenciam a enquete e os resultados de torneio referenciam o confronto atual. Em conflito de revisão, confira as mudanças e confirme de novo.

No Xbox, abra Sistema e ajustes e depois Bloom Doctor. Uma chamada aceita pelo sistema não garante que o jogo abriu. Use a ficha do jogo para relatar falhas e marcar o resultado dos testes. Em Minha coleção use RT para ver medalhas e recomendações.

Para examinar uma cópia privada da configuração, rode python3 tools/doctor.py CAMINHO. Com --stage PASTA_NOVA o utilitário guarda o original e uma proposta de restauração dos botões e eixos do primeiro controle. A configuração contém credenciais. Guarde os arquivos fora do repositório. A ferramenta não grava no console.

### Biblioteca no celular

A seleção da casa usa `art/index.json` dentro de BLOOM_DATA. Cada entrada contém `id` numérico positivo, `title` e `system` iguais aos do catálogo. Guarde a imagem em `art/<id>.webp`. Sem o pacote, a biblioteca abre com todos os jogos. Reinicie o serviço após atualizar o índice.

A seleção do anfitrião sobrevive ao reinício do serviço até completar dez minutos. O celular exibe a confirmação de envio. A Festa não inicia o emulador.
