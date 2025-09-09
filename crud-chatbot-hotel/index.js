const venom = require("venom-bot");
const axios = require("axios");
const moment = require("moment");
const validator = require("validator");

const CONFIG = {
  API_BASE_URL: process.env.API_BASE_URL || "http://localhost:3000",
  SESSION_NAME: "hotel-bot",
  WELCOME_MESSAGE:
    "Bem-vindo à *Pousada Tacaratu*! 🏝️\nEscolha uma opção:\n1. Fazer reserva\n2. Consultar reserva\n3. Informações\n4. Falar com atendente",
  INVALID_OPTION: "Opção inválida. Digite 1, 2, 3 ou 4.",
  INVALID_CPF:
    "CPF inválido. Tente novamente (11 dígitos, somente números). ❌",
  INVALID_DATE:
    "Formato de data inválido. Use: DD/MM/YYYY HH:mm a DD/MM/YYYY HH:mm (ex: 24/06/2025 14:00 a 31/06/2025 13:00)",
  INVALID_EMAIL: "Email inválido. Tente novamente:",
  INVALID_PHONE: "Telefone inválido. Deve conter 10 ou 11 dígitos (com DDD):",
  NO_ROOMS: "Nenhum quarto disponível no momento. Tente novamente mais tarde.",
  INVALID_ROOM:
    "Opção de quarto inválida. Escolha o número correspondente ao quarto:",
  ATTENDANT_MESSAGE:
    "Encaminhando para um atendente. Nosso horário é de 6h às 23h. Aguarde um momento. ⏳",
  GOODBYE_MESSAGE:
    "Obrigado por conversar com a Pousada Tacaratu. 🌅 Até logo!",
};

venom
  .create({
    session: CONFIG.SESSION_NAME,
    browserArgs: ["--no-sandbox", "--disable-setuid-sandbox", "--headless=new"],
    debug: process.env.NODE_ENV !== "production",
  })
  .then((client) => start(client))
  .catch((error) => {
    console.error("Erro ao iniciar o Venom-bot:", error);
    process.exit(1);
  });

function start(client) {
  const userStates = new Map();

  client.onMessage(async (message) => {
    try {
      if (
        !message.isGroupMsg &&
        message.type === "chat" &&
        typeof message.body === "string" &&
        message.from.endsWith("@c.us")
      ) {
        const from = message.from;
        const rawBody = validator.trim(message.body);
        const body = rawBody.toLowerCase();

        if (!userStates.has(from)) {
          userStates.set(from, { step: "menu", data: {} });
          await sendMessage(client, from, CONFIG.WELCOME_MESSAGE);
          return;
        }

        const state = userStates.get(from);
        await processMessage(client, from, body, rawBody, state, userStates);
      }
    } catch (error) {
      console.error("Error processing message:", error);
      await sendMessage(
        client,
        message.from,
        "Ocorreu um erro. Tente novamente."
      );
    }
  });
}

async function processMessage(client, from, body, rawBody, state, userStates) {
  switch (state.step) {
    case "menu":
      await handleMenu(client, from, body, state, userStates);
      break;
    case "awaiting_cpf":
      await handleCpf(client, from, rawBody, state, userStates);
      break;
    case "awaiting_name":
      await handleName(client, from, rawBody, state);
      break;
    case "awaiting_email":
      await handleEmail(client, from, rawBody, state);
      break;
    case "awaiting_phone":
      await handlePhone(client, from, rawBody, state, userStates);
      break;
    case "awaiting_dates":
      await handleDates(client, from, rawBody, state, userStates);
      break;
    case "choose_room":
      await handleRoomChoice(client, from, body, state, userStates);
      break;
    case "confirm_reservation":
      await handleConfirmReservation(client, from, body, state, userStates);
      break;
    case "consult_reservation":
      await handleConsultReservation(client, from, rawBody, state, userStates);
      break;
    case "confirm_return":
      await handleConfirmReturn(client, from, body, userStates);
      break;
    default:
      await sendMessage(client, from, CONFIG.WELCOME_MESSAGE);
      userStates.set(from, { step: "menu", data: {} });
  }
}

async function handleMenu(client, from, body, state, userStates) {
  if (!["1", "2", "3", "4"].includes(body)) {
    await sendMessage(client, from, CONFIG.INVALID_OPTION);
    return;
  }

  switch (body) {
    case "1":
      await sendMessage(client, from, "Informe seu CPF (somente números):");
      state.step = "awaiting_cpf";
      break;
    case "2":
      await sendMessage(client, from, "Informe seu CPF para buscar reservas:");
      state.step = "consult_reservation";
      break;
    case "3":
      await sendMessage(
        client,
        from,
        "A Pousada Tacaratu oferece quartos confortáveis, café da manhã incluso, Wi-Fi gratuito e vista para o rio.\nDeseja voltar ao menu? (sim/não)"
      );
      state.step = "confirm_return";
      break;
    case "4":
      await sendMessage(client, from, CONFIG.ATTENDANT_MESSAGE);
      userStates.delete(from);
      break;
  }
}

async function handleCpf(client, from, rawBody, state, userStates) {
  const cpf = validator.blacklist(rawBody, "\\D");
  if (!validator.isLength(cpf, { min: 11, max: 11 })) {
    await sendMessage(client, from, CONFIG.INVALID_CPF);
    return;
  }

  try {
    const user = await axios
      .get(`${CONFIG.API_BASE_URL}/usuarios/${cpf}`)
      .then((r) => r.data)
      .catch(() => null);

    if (!user || typeof user !== "object" || !user.nome || !user.id) {
      await sendMessage(
        client,
        from,
        "Não encontramos cadastro com esse CPF. Informe seu nome completo:"
      );
      state.step = "awaiting_name";
    } else {
      state.data.user = user;
      await sendMessage(
        client,
        from,
        `Cadastro encontrado no nome de *${user.nome}*.\nInforme a data e hora da reserva (ex: 24/06/2025 14:00 a 31/06/2025 13:00):`
      );
      state.step = "awaiting_dates";
    }
    state.data.cpf = cpf;
  } catch (error) {
    console.error("Error fetching user by CPF:", error);
    await sendMessage(client, from, "Erro ao verificar CPF. Tente novamente.");
    userStates.delete(from);
  }
}

async function handleName(client, from, rawBody, state) {
  if (!validator.isLength(rawBody, { min: 2, max: 100 })) {
    await sendMessage(
      client,
      from,
      "Nome inválido. Informe seu nome completo:"
    );
    return;
  }
  state.data.nome = validator.escape(rawBody);
  await sendMessage(client, from, "Informe seu email:");
  state.step = "awaiting_email";
}

async function handleEmail(client, from, rawBody, state) {
  const email = validator.trim(rawBody);
  if (!validator.isEmail(email)) {
    await sendMessage(client, from, CONFIG.INVALID_EMAIL);
    return;
  }
  state.data.email = email;
  await sendMessage(client, from, "Informe seu telefone com DDD:");
  state.step = "awaiting_phone";
}

async function handlePhone(client, from, rawBody, state, userStates) {
  const tel = validator.blacklist(rawBody, "\\D");
  if (!validator.isLength(tel, { min: 10, max: 11 })) {
    await sendMessage(client, from, CONFIG.INVALID_PHONE);
    return;
  }

  try {
    const { nome, cpf, email } = state.data;
    const user = await axios
      .post(`${CONFIG.API_BASE_URL}/usuarios`, {
        nome: validator.escape(nome),
        cpf,
        email,
        telefone: tel,
      })
      .then((r) => r.data)
      .catch(() => null);

    if (!user || typeof user !== "object" || !user.id) {
      await sendMessage(
        client,
        from,
        "Erro ao cadastrar. Tente novamente mais tarde."
      );
      userStates.delete(from);
      return;
    }

    state.data.user = { id: user.id, nome: user.nome };
    await sendMessage(
      client,
      from,
      `Cadastro realizado com sucesso para *${user.nome}*!\nInforme a data e hora da reserva (ex: 24/06/2025 14:00 a 31/06/2025 13:00):`
    );
    state.step = "awaiting_dates";
  } catch (error) {
    console.error("Error registering user:", error);
    await sendMessage(
      client,
      from,
      "Erro ao cadastrar. Tente novamente mais tarde."
    );
    userStates.delete(from);
  }
}

async function handleDates(client, from, rawBody, state, userStates) {
  const dateRegex =
    /^\d{2}\/\d{2}\/\d{4}\s+\d{2}:\d{2}\s+a\s+\d{2}\/\d{2}\/\d{4}\s+\d{2}:\d{2}$/;
  if (!dateRegex.test(rawBody)) {
    await sendMessage(client, from, CONFIG.INVALID_DATE);
    return;
  }

  const [checkinStr, checkoutStr] = rawBody.split(" a ").map((s) => s.trim());
  const checkin = moment(checkinStr, "DD/MM/YYYY HH:mm", true);
  const checkout = moment(checkoutStr, "DD/MM/YYYY HH:mm", true);

  if (
    !checkin.isValid() ||
    !checkout.isValid() ||
    checkin.isSameOrAfter(checkout)
  ) {
    await sendMessage(
      client,
      from,
      "Datas ou horários inválidos. O check-in deve ser anterior ao check-out."
    );
    return;
  }

  state.data.checkin = checkin.format("YYYY-MM-DD HH:mm:ss");
  state.data.checkout = checkout.format("YYYY-MM-DD HH:mm:ss");

  try {
    const rooms = await axios
      .get(`${CONFIG.API_BASE_URL}/quartos/disponiveis`)
      .then((r) => r.data)
      .catch(() => []);

    if (!Array.isArray(rooms) || !rooms.length) {
      await sendMessage(client, from, CONFIG.NO_ROOMS);
      userStates.delete(from);
      return;
    }

    let msg = "Escolha um quarto digitando o número correspondente:\n";
    rooms.forEach((q, i) => {
      if (q && typeof q === "object" && q.numero && q.tipo) {
        msg += `\n${i + 1}. Quarto ${q.numero} - Tipo: ${q.tipo}`;
      }
    });
    state.data.rooms = rooms;
    state.step = "choose_room";
    await sendMessage(client, from, msg);
  } catch (error) {
    console.error("Error fetching available rooms:", error);
    await sendMessage(client, from, "Erro ao buscar quartos. Tente novamente.");
    userStates.delete(from);
  }
}

async function handleRoomChoice(client, from, body, state, userStates) {
  const index = parseInt(body) - 1;
  const rooms = state.data.rooms;
  if (isNaN(index) || index < 0 || index >= rooms.length || !rooms[index]) {
    await sendMessage(client, from, CONFIG.INVALID_ROOM);
    return;
  }

  state.data.selectedRoom = rooms[index];
  await sendMessage(
    client,
    from,
    `✅ Quarto ${rooms[index].numero} (${
      rooms[index].tipo
    }) selecionado.\nConfirme sua reserva:\n📅 Check-in: ${moment(
      state.data.checkin
    ).format("DD/MM/YYYY HH:mm")}\n📅 Check-out: ${moment(
      state.data.checkout
    ).format("DD/MM/YYYY HH:mm")}\nDeseja confirmar? (sim/não)`
  );
  state.step = "confirm_reservation";
}

async function handleConfirmReservation(client, from, body, state, userStates) {
  if (!["sim", "s"].includes(body)) {
    await sendMessage(
      client,
      from,
      "Reserva cancelada. Deseja voltar ao menu? (sim/não)"
    );
    state.step = "confirm_return";
    return;
  }

  try {
    const userId = state.data.user.id;
    const room = state.data.selectedRoom;
    const reserva = await axios
      .post(`${CONFIG.API_BASE_URL}/reservas`, {
        usuario_id: userId,
        quarto_id: room.id,
        checkin: state.data.checkin,
        checkout: state.data.checkout,
      })
      .then((r) => r.data)
      .catch(() => null);

    if (!reserva || typeof reserva !== "object") {
      await sendMessage(
        client,
        from,
        "Erro ao registrar a reserva. Tente novamente."
      );
      userStates.delete(from);
      return;
    }

    await sendMessage(
      client,
      from,
      `✅ *Reserva confirmada!*\n📅 Check-in: ${moment(
        state.data.checkin
      ).format("DD/MM/YYYY HH:mm")}\n📅 Check-out: ${moment(
        state.data.checkout
      ).format("DD/MM/YYYY HH:mm")}\n🛏️ Quarto ${room.numero} (${
        room.tipo
      })\n\nUm atendente entrará em contato em breve.`
    );
    userStates.delete(from);
  } catch (error) {
    console.error("Error creating reservation:", error);
    await sendMessage(
      client,
      from,
      "Erro ao registrar a reserva. Tente novamente."
    );
    userStates.delete(from);
  }
}

async function handleConsultReservation(
  client,
  from,
  rawBody,
  state,
  userStates
) {
  const cpf = validator.blacklist(rawBody, "\\D");
  if (!validator.isLength(cpf, { min: 11, max: 11 })) {
    await sendMessage(client, from, CONFIG.INVALID_CPF);
    return;
  }

  try {
    const user = await axios
      .get(`${CONFIG.API_BASE_URL}/usuarios/${cpf}`)
      .then((r) => r.data)
      .catch(() => null);
    const reservas = await axios
      .get(`${CONFIG.API_BASE_URL}/reservas/${cpf}`)
      .then((r) => r.data)
      .catch(() => []);

    if (!user || typeof user !== "object") {
      await sendMessage(
        client,
        from,
        "Nenhum cadastro encontrado com esse CPF. Deseja voltar ao menu? (sim/não)"
      );
    } else if (!Array.isArray(reservas) || !reservas.length) {
      await sendMessage(
        client,
        from,
        `Cadastro encontrado: *${user.nome}*\nMas não há reservas ativas.\nDeseja voltar ao menu? (sim/não)`
      );
    } else {
      let msg = `📋 Reservas para *${user.nome}*:\n📧 Email: ${user.email}\n📞 Telefone: ${user.telefone}\n`;
      reservas.forEach((r, i) => {
        if (r && typeof r === "object" && r.checkin && r.checkout && r.tipo) {
          msg += `\n${i + 1}. ${moment(r.checkin).format(
            "DD/MM/YYYY HH:mm"
          )} a ${moment(r.checkout).format("DD/MM/YYYY HH:mm")} - Quarto: ${
            r.tipo
          }`;
        }
      });
      msg += "\n\nDeseja voltar ao menu? (sim/não)";
      await sendMessage(client, from, msg);
    }
    state.step = "confirm_return";
  } catch (error) {
    console.error("Error consulting reservation:", error);
    await sendMessage(
      client,
      from,
      "Erro ao consultar reservas. Tente novamente."
    );
    userStates.delete(from);
  }
}

async function handleConfirmReturn(client, from, body, userStates) {
  if (["sim", "s"].includes(body)) {
    await sendMessage(client, from, CONFIG.WELCOME_MESSAGE);
    userStates.set(from, { step: "menu", data: {} });
  } else {
    await sendMessage(client, from, CONFIG.GOODBYE_MESSAGE);
    userStates.delete(from);
  }
}

async function sendMessage(client, to, message) {
  try {
    await client.sendText(to, message);
  } catch (error) {
    console.error("Error sending message:", error);
  }
}
