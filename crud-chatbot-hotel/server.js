const express = require("express");
const mysql = require("mysql2");
const bodyParser = require("body-parser");
const app = express();
const port = process.env.PORT || 3000;

app.use(bodyParser.json());

const db = mysql.createConnection({
  host: process.env.DB_HOST || "localhost",
  user: process.env.DB_USER || "root",
  password: process.env.DB_PASSWORD || "",
  database: process.env.DB_NAME || "apiTest",
});

db.connect((err) => {
  if (err) {
    console.error("Erro ao conectar ao MySQL:", err);
    process.exit(1);
  }
  console.log("Conectado ao MySQL.");
});

app.get("/init", (req, res) => {
  const usersTable = `CREATE TABLE IF NOT EXISTS usuarios (
    id INT AUTO_INCREMENT PRIMARY KEY,
    nome VARCHAR(100),
    cpf VARCHAR(14) UNIQUE,
    email VARCHAR(100),
    telefone VARCHAR(20)
  )`;

  const roomsTable = `CREATE TABLE IF NOT EXISTS quartos (
    id INT AUTO_INCREMENT PRIMARY KEY,
    numero INT NOT NULL,
    tipo VARCHAR(50),
    descricao TEXT,
    disponivel BOOLEAN DEFAULT true
  )`;

  const reservasTable = `CREATE TABLE IF NOT EXISTS reservas (
    id INT AUTO_INCREMENT PRIMARY KEY,
    usuario_id INT,
    quarto_id INT,
    checkin DATETIME,
    checkout DATETIME,
    status VARCHAR(20) DEFAULT 'pendente',
    FOREIGN KEY (usuario_id) REFERENCES usuarios(id),
    FOREIGN KEY (quarto_id) REFERENCES quartos(id)
  )`;

  db.query(usersTable, (err) => {
    if (err) return res.status(500).send(err);
    db.query(roomsTable, (err) => {
      if (err) return res.status(500).send(err);
      db.query(reservasTable, (err) => {
        if (err) return res.status(500).send(err);
        res.send("Tabelas criadas com sucesso.");
      });
    });
  });
});

app.get("/usuarios/:cpf", (req, res) => {
  const cpf = req.params.cpf.replace(/\D/g, "");
  db.query("SELECT * FROM usuarios WHERE cpf = ?", [cpf], (err, results) => {
    if (err) return res.status(500).send(err);
    res.json(results[0] || null);
  });
});

app.post("/usuarios", (req, res) => {
  const { nome, cpf, email, telefone } = req.body;
  if (!nome || !cpf || !email || !telefone) {
    return res.status(400).send("Todos os campos são obrigatórios.");
  }
  db.query(
    "INSERT INTO usuarios (nome, cpf, email, telefone) VALUES (?, ?, ?, ?)",
    [nome, cpf, email, telefone],
    (err, result) => {
      if (err) return res.status(500).send(err);
      res.json({ id: result.insertId, nome });
    }
  );
});

app.get("/quartos/disponiveis", (req, res) => {
  db.query("SELECT * FROM quartos WHERE disponivel = true", (err, results) => {
    if (err) return res.status(500).send(err);
    res.json(results);
  });
});

// Obter todas as reservas
app.get("/reservas", (req, res) => {
  const query = `
    SELECT 
      r.id AS reserva_id,
      r.checkin,
      r.checkout,
      r.status,
      u.id AS usuario_id,
      u.nome AS usuario_nome,
      u.cpf AS usuario_cpf,
      q.id AS quarto_id,
      q.numero AS quarto_numero,
      q.tipo AS quarto_tipo
    FROM 
      reservas r
      INNER JOIN usuarios u ON r.usuario_id = u.id
      INNER JOIN quartos q ON r.quarto_id = q.id
    ORDER BY 
      r.checkin ASC
  `;
  
  db.query(query, (err, results) => {
    if (err) {
      console.error("Erro ao buscar reservas:", err);
      return res.status(500).send("Erro ao buscar reservas.");
    }
    res.json(results);
  });
});
app.post("/reservas", (req, res) => {
  const { usuario_id, quarto_id, checkin, checkout } = req.body;

  // Validar campos obrigatórios
  if (!usuario_id || !quarto_id || !checkin || !checkout) {
    return res.status(400).send("Todos os campos são obrigatórios.");
  }

  // Iniciar transação
  db.beginTransaction((err) => {
    if (err) {
      console.error("Erro ao iniciar transação:", err);
      return res.status(500).send("Erro ao iniciar transação.");
    }

    // Verificar se usuario_id existe
    db.query(
      "SELECT id FROM usuarios WHERE id = ?",
      [usuario_id],
      (err, userResult) => {
        if (err) {
          console.error("Erro ao verificar usuário:", err);
          return db.rollback(() =>
            res.status(500).send("Erro ao verificar usuário.")
          );
        }
        if (userResult.length === 0) {
          return db.rollback(() =>
            res.status(400).send("Usuário não encontrado.")
          );
        }

        // Verificar se quarto_id existe e está disponível
        db.query(
          "SELECT id FROM quartos WHERE id = ? AND disponivel = true",
          [quarto_id],
          (err, roomResult) => {
            if (err) {
              console.error("Erro ao verificar quarto:", err);
              return db.rollback(() =>
                res.status(500).send("Erro ao verificar quarto.")
              );
            }
            if (roomResult.length === 0) {
              return db.rollback(() =>
                res.status(400).send("Quarto não encontrado ou indisponível.")
              );
            }

            // Validar formato de data
            const moment = require("moment");
            const checkinDate = moment(checkin, "YYYY-MM-DD HH:mm:ss", true);
            const checkoutDate = moment(checkout, "YYYY-MM-DD HH:mm:ss", true);
            if (!checkinDate.isValid() || !checkoutDate.isValid()) {
              return db.rollback(() =>
                res.status(400).send("Formato de data inválido.")
              );
            }
            if (checkinDate.isSameOrAfter(checkoutDate)) {
              return db.rollback(() =>
                res.status(400).send("Check-in deve ser anterior ao check-out.")
              );
            }

            // Inserir reserva
            db.query(
              "INSERT INTO reservas (usuario_id, quarto_id, checkin, checkout) VALUES (?, ?, ?, ?)",
              [usuario_id, quarto_id, checkin, checkout],
              (err, result) => {
                if (err) {
                  console.error("Erro ao inserir reserva:", err);
                  return db.rollback(() =>
                    res.status(500).send("Erro ao inserir reserva.")
                  );
                }

                // Atualizar disponibilidade do quarto
                db.query(
                  "UPDATE quartos SET disponivel = false WHERE id = ?",
                  [quarto_id],
                  (err) => {
                    if (err) {
                      console.error("Erro ao atualizar quarto:", err);
                      return db.rollback(() =>
                        res.status(500).send("Erro ao atualizar quarto.")
                      );
                    }

                    // Confirmar transação
                    db.commit((err) => {
                      if (err) {
                        console.error("Erro ao confirmar transação:", err);
                        return db.rollback(() =>
                          res.status(500).send("Erro ao confirmar transação.")
                        );
                      }
                      res.json({ id: result.insertId });
                    });
                  }
                );
              }
            );
          }
        );
      }
    );
  });
});

app.get("/reservas/:cpf", (req, res) => {
  const cpf = req.params.cpf.replace(/\D/g, "");
  db.query(
    `SELECT r.*, q.tipo, u.nome, u.email, u.telefone 
     FROM reservas r
     JOIN usuarios u ON r.usuario_id = u.id
     JOIN quartos q ON r.quarto_id = q.id
     WHERE u.cpf = ?`,
    [cpf],
    (err, results) => {
      if (err) return res.status(500).send(err);
      res.json(results);
    }
  );
});


// Adicione após as rotas existentes, antes do app.listen
app.delete("/usuarios/:cpf", (req, res) => {
  const cpf = req.params.cpf.replace(/\D/g, "");
  if (!cpf || cpf.length !== 11) {
    return res.status(400).send("CPF inválido. Deve conter 11 dígitos.");
  }

  db.query(
    "DELETE FROM usuarios WHERE cpf = ?",
    [cpf],
    (err, result) => {
      if (err) {
        console.error("Erro ao excluir usuário:", err);
        return res.status(500).send("Erro ao excluir usuário.");
      }
      if (result.affectedRows === 0) {
        return res.status(404).send("Usuário não encontrado.");
      }
      res.json({ message: "Usuário e suas reservas excluídos com sucesso." });
    }
  );
});
app.listen(port, () => {
  console.log(`API rodando em http://localhost:${port}`);
});
