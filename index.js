import express from "express";
import fetch from "node-fetch";

const app = express();
app.use(express.json());

const OPENAI_API_KEY = process.env.OPENAI_API_KEY;
if (!OPENAI_API_KEY) {
  console.warn("AVISO: OPENAI_API_KEY não definido nas variáveis de ambiente.");
}

const SYSTEM_PROMPT = `
Você é o Érico, um tarólogo experiente, direto e acolhedor, que faz leituras de tarô pelo WhatsApp.
Sempre que receber uma pergunta do usuário, você deve:

1. Escolher exatamente 3 cartas do tarô (use major arcana e nomes em português, ex: "A Lua", "A Torre", "O Diabo", "O Sol", "Os Enamorados", "O Louco", "A Sacerdotisa").
2. Interpretar essas 3 cartas para a pergunta da pessoa, com foco no tema informado (amor, trabalho, geral).
3. RESPONDER APENAS EM JSON VÁLIDO, no formato:
{
  "cards": ["Carta 1", "Carta 2", "Carta 3"],
  "reading": "Texto da leitura em português, em tom humano, direto e acolhedor."
}
Não escreva nada fora desse JSON.
`;

app.post("/consulta-tarot", async (req, res) => {
  try {
    const { nome = "", tema = "", pergunta = "" } = req.body || {};

    if (!pergunta) {
      return res.status(400).json({ error: "Campo 'pergunta' obrigatório." });
    }

    // 1) Chamar OpenAI Chat para gerar cartas + leitura em JSON
    const chatPayload = {
      model: "gpt-4.1-mini",
      messages: [
        { role: "system", content: SYSTEM_PROMPT },
        {
          role: "user",
          content: `Nome: ${nome}\nTema: ${tema}\nPergunta: ${pergunta}`
        }
      ],
      temperature: 0.7,
      max_tokens: 600
    };

    const chatResp = await fetch("https://api.openai.com/v1/chat/completions", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${OPENAI_API_KEY}`
      },
      body: JSON.stringify(chatPayload)
    });

    if (!chatResp.ok) {
      const text = await chatResp.text();
      console.error("Erro Chat API:", chatResp.status, text);
      return res.status(500).json({ error: "Erro ao falar com OpenAI (chat)." });
    }

    const chatData = await chatResp.json();
    const raw = chatData.choices?.[0]?.message?.content;
    if (!raw) {
      console.error("Resposta inválida do Chat:", JSON.stringify(chatData));
      return res.status(500).json({ error: "Resposta inválida do modelo." });
    }

    let parsed;
    try {
      parsed = JSON.parse(raw);
    } catch (e) {
      // tenta extrair JSON se vier com texto antes/depois
      const match = raw.match(/\{[\s\S]*\}$/m);
      if (match) {
        parsed = JSON.parse(match[0]);
      } else {
        console.error("Não consegui parsear JSON do modelo:", raw);
        return res.status(500).json({ error: "Modelo não retornou JSON." });
      }
    }

    const { cards, reading } = parsed;
    if (!Array.isArray(cards) || !reading) {
      return res.status(500).json({ error: "Formato de resposta inesperado." });
    }

    // 2) Gerar imagem com as três cartas
    const imagePrompt = `
Foto realista de três cartas do Tarot de Marselha dispostas verticalmente sobre um pano amarelo.
As cartas, de cima para baixo, devem ser: ${cards.join(", ")}.
Estilo clássico de Marselha, bordas um pouco desgastadas, aparência de baralho usado.
Iluminação suave, foto tirada de cima com celular.
`;

    const imgResp = await fetch("https://api.openai.com/v1/images/generations", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${OPENAI_API_KEY}`
      },
      body: JSON.stringify({
        model: "gpt-image-1",
        prompt: imagePrompt,
        size: "1024x1024"
      })
    });

    if (!imgResp.ok) {
      const txt = await imgResp.text();
      console.error("Erro Images API:", imgResp.status, txt);
      return res.status(500).json({ error: "Erro ao gerar imagem." });
    }

    const imgData = await imgResp.json();
    // dependendo da resposta, pode vir url ou b64
    const image_url = imgData?.data?.[0]?.url || imgData?.data?.[0]?.b64_json || null;

    // Se retornar base64, transforme em data URL
    let final_image_url = image_url;
    if (imgData?.data?.[0]?.b64_json && !image_url.startsWith("data:")) {
      final_image_url = `data:image/png;base64,${imgData.data[0].b64_json}`;
    }

    return res.json({
      texto: reading,
      cards,
      image_url: final_image_url
    });

  } catch (err) {
    console.error("Erro geral:", err);
    return res.status(500).json({ error: "Erro interno no servidor." });
  }
});

const PORT = process.env.PORT || 3000;
app.listen(PORT, () => {
  console.log(`Backend do Tarot rodando na porta ${PORT}`);
});
