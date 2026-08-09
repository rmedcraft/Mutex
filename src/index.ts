import * as Discord from "discord.js";
import * as dotenv from "dotenv";
import { RPS } from "./RPS";
import { slashRegister } from "./slashRegistry";
import { online, version } from "./minecraft";
import connectToDatabase from "./mongo";
import * as fs from "fs"
import figlet from "figlet";
dotenv.config();

export enum Friends {
    rowan = "302174399283462146",
    andie = "760243097673793557",
    ozzy = "584866818964062218",
    robin = "329075693617152041",
    bell = "207896909732511745",
    connor = "592471206003867649",
    mada = "320337376016728074",
    cam = "933386180265910342",
    selin = "690986492411117659"
}

const client = new Discord.Client({

    // intents: ["Guilds", "GuildMessages", "GuildMembers", "GuildMessageReactions", "DirectMessageReactions", "MessageContent"]
    intents: 42499

});

client.on("clientReady", () => {
    console.log("Registering Commands")

    client.guilds.cache.forEach(guild => {
        console.log(`Server: ${guild.name} (${guild.id})`);
        if (!client.user) return
        slashRegister(client.user.id, guild.id)
    });

    console.log("Bot is ready :O");
});

// registers the slash commands individually for each server the bot joins.
// its possible to register the commands without the serverID, but that takes an hour to go through and I no wanna during testing
client.on("guildCreate", (guild) => {
    if (!client.user) return
    slashRegister(client.user.id, guild.id);
});

client.on("messageCreate", (message) => {
    if (message.author.bot) {
        return
    }

    const evilRegex = /(6|six|6️⃣|seis|sechs)\s*(or|and|[\,\\\/\.])*\s*(7|seven|7️⃣|siete|sept|sieben)/
    const content = message.cleanContent.toLowerCase()

    const has67 = () => {
        return evilRegex.test(content)
    }

    if (has67()) {
        message.react("6️⃣").then(() => {
            message.react("7️⃣")
        });
    }
})

// commands here!
client.on("interactionCreate", async (interaction) => {
    if (interaction.isCommand() && interaction.isChatInputCommand()) {
        // check commands  
        if (interaction.commandName === "github") {
            interaction.reply("Code for this bot can be found here: https://github.com/rmedcraft/mutex\n\nFind the rest of my projects at https://github.com/rmedcraft");
        }
        if (interaction.commandName === "rps") {
            RPS(interaction);
        }
        if (interaction.commandName === "coinflip") {
            const random = Math.floor(Math.random() * 2);
            if (random === 0) {
                interaction.reply("The coin landed on **Heads**");
            } else {
                interaction.reply("The coin landed on **Tails**");
            }
        }
        if (interaction.commandName === "minecraft") {
            const ip = interaction.options.getString("ip")!;
            if (interaction.options.getSubcommand() === "online") {
                online(interaction, ip);
            }

            if (interaction.options.getSubcommand() === "version") {
                version(interaction, ip);
            }
        }
        if (interaction.commandName === "channels") {
            if (!(interaction.member as Discord.GuildMember).permissions.has("Administrator")) {
                interaction.reply("You need to have admin permissions in the server to run this command");
                return;
            }

            await interaction.deferReply();

            const db = await connectToDatabase();
            if (!db) {
                console.log("Error connecting to database")
                return
            }
            const collection = db.collection("servers");
            if (!interaction.guild) return
            const serverInfo = await collection.find({ serverID: interaction.guild.id }).toArray();
            // verifies the server info exists
            if (serverInfo.length === 0) {
                collection.insertOne({ serverID: interaction.guild.id });
            }

            if (interaction.options.getSubcommand() === "changeall") {
                const name = interaction.options.getString("name")!;

                const channelData: { [key: string]: string } = {}

                interaction.guild.channels.cache.forEach(async channel => {
                    // add a list of each channelID and its name to an array & put that in mongodb, if the mongodb entry already exists dont do that

                    channelData[channel.id] = channel.name;

                    await channel.setName(name);
                });

                // const userData = {};
                // interaction.guild.members.cache.forEach(async (user) => {
                //     if (user.roles.highest.position < interaction.guild.members.resolve(client.user).roles.highest.position) {
                //         userData[user.id] = user.nickname;

                //         await user.setNickname(name);
                //     }
                // });

                // serverInfo exists if the channelData doesnt exist, we want to update the database if the channelData doesnt exist, dont otherwise
                const serverInfo = await collection.findOne({ serverID: interaction.guild.id, channelData: { $exists: false } });
                if (serverInfo) {
                    collection.updateOne({ serverID: interaction.guild.id }, { $set: { channelData: channelData } });

                    // send the DM to rowan if I'm in the server, otherwise send the DM to the person who ran the command
                    const user = interaction.guild.members.cache.get(Friends.rowan) ?? interaction.member!.user as Discord.User
                    const userDM = await user.createDM()


                    let objString = "{ ";

                    Object.entries(channelData).forEach(([key, value]: [string, string]) => {
                        objString += `"${key}": "${value}", `;
                    });

                    objString = objString.substring(0, objString.length - 2);

                    objString += " }";

                    let sendString =
                        `This is a backup for the server data. If you're unable to revert your server back, send this to Rowan and he'll fix it
db.servers.updateOne({serverID: "${interaction.guild.id}"}, {$set: {channelData: ${objString}}}, {upsert: true})`;

                    if (sendString.length < 2000) {
                        userDM.send(sendString);
                    } else {
                        fs.writeFileSync("temp.txt", sendString);

                        userDM.send({
                            files: [{
                                attachment: "temp.txt",
                                name: "backup.txt"
                            }]
                        }).then(() => {
                            fs.unlinkSync("temp.txt");
                        });
                    }
                }

                interaction.editReply("Changed all channel names to " + name);
                console.log(channelData);
            }
            if (interaction.options.getSubcommand() === "revert") {
                // get the mongoDB entry, get each channel by its channelID, revert them all back to what they were before, delete the mongoDB entry
                const serverInfo = await collection.findOne({ serverID: interaction.guild.id });
                if (!serverInfo) {
                    console.log("Error fetching server info")
                    return
                }
                const channelData = serverInfo.channelData;

                if (!channelData) {
                    interaction.editReply("No channel data to revert back to");
                    return;
                }

                Object.entries(channelData).forEach(([key, value]) => {
                    const channel = interaction.guild!.channels.cache.get(key)!;
                    channel.setName(value as string);
                });

                // const userData = serverInfo.userData;
                // console.log("Bot Name", interaction.guild.members.resolve(client.user).nickname);
                // Object.entries(userData).forEach(([key, value]: [string, string]) => {
                //     const user = interaction.guild.members.cache.get(key);
                //     if (user.roles.highest.position < interaction.guild.members.resolve(client.user).roles.highest.position) {
                //         user.setNickname(value);
                //     }
                // });

                // deletes the entry so it knows to update it if this is ever run again
                await collection.updateOne({ serverID: interaction.guild.id }, { $unset: { channelData: {} } });
                // await collection.updateOne({ serverID: interaction.guild.id }, { $unset: { userData: {} } });

                interaction.editReply("All names have been reverted back");
            }
        }
        if (interaction.commandName === "countchannels") {
            let textCt = 0;
            let voiceCt = 0;
            interaction.guild!.channels.cache.forEach((channel) => {
                if (channel.isTextBased()) {
                    textCt++;
                }
                if (channel.isVoiceBased()) {
                    voiceCt++;
                }
            });

            interaction.reply(`There are ${textCt} text channels\n\nThere are ${voiceCt} voice channels`);
        }

        if (interaction.commandName === "transcribe") {
            await interaction.deferReply();

            const transcribeAudio = async (url: string): Promise<string> => {
                try {
                    console.log("Transcribing audio")
                    // uses whisperAI https://www.assemblyai.com/docs/pre-recorded-audio/getting-started/transcribe-an-audio-file
                    const apiURL = "https://api.assemblyai.com"
                    const headers: any = {
                        authorization: process.env.WHISPER_KEY,
                    };
                    const data = {
                        audio_url: url,
                        speech_models: ["universal-2"],
                        language_detection: true,
                        speaker_labels: true,
                    };

                    let res = await fetch(`${apiURL}/v2/transcript`, {
                        method: "POST",
                        headers: { ...headers, "Content-Type": "application/json" },
                        body: JSON.stringify(data),
                    });

                    if (!res.ok) throw new Error(`Error: ${res.status}\n${res.text}`);

                    const transcriptResponse = await res.json();

                    const transcriptId = transcriptResponse.id;

                    // wait for the api endpoint to finish transcribing the message
                    const pollingEndpoint = `${apiURL}/v2/transcript/${transcriptId}`;
                    while (true) {
                        res = await fetch(pollingEndpoint, { headers });
                        if (!res.ok) throw new Error(`Error: ${res.status}`);
                        const transcriptionResult = await res.json();
                        if (transcriptionResult.status === "completed") {
                            console.log("Transcribed:", transcriptionResult.text)
                            return transcriptionResult.text;
                        } else if (transcriptionResult.status === "error") {
                            throw new Error(`Transcription failed: ${transcriptionResult.error}`);
                        } else {
                            await new Promise((resolve) => setTimeout(resolve, 3000));
                        }
                    }

                } catch (error) {
                    console.error(error)
                    return "Error transcribing message"
                }
            }
            let reply = new Discord.EmbedBuilder()
            const link = interaction.options.getString("messagelink", false);
            if (!link) {
                // transcribe the most recent voice message in the channel
                console.log("Transcribing a recent voice message")

                const channel = interaction.channel
                const messages = await channel!.messages.fetch({ limit: 100 })

                let foundVoice = false
                for (const [messageID, message] of messages) {
                    if (message.attachments.size === 0) continue;

                    const voice = message.attachments.first();
                    if (!voice || !voice.contentType!.startsWith("audio")) continue;

                    const replyText = await transcribeAudio(voice!.url)
                    reply = new Discord.EmbedBuilder()
                        .setColor(0xFFFFFF)
                        .setAuthor({ name: message.author.displayName, iconURL: message.author.displayAvatarURL() })
                        .setDescription(`${replyText}`)
                        .addFields(
                            { name: "**Source**", value: `[**Jump!**](https://discord.com/channels/${interaction.guildId}/${message.channelId}/${messageID})` }
                        )
                        .setFooter({ text: "This costs me money. Please be nice" })
                    foundVoice = true
                    break
                }

                // if none of the 100 messages had a voice message
                if (!foundVoice) {
                    reply = new Discord.EmbedBuilder()
                        .setColor(0xFF0000)
                        .setTitle(`Error`)
                        .setDescription(`No voice message found within 100 messages. Please provide a link to a message you want to transcribe`)
                }
            } else {
                // transcribe the message given by link
                const [, channelID, messageID] = link.slice("https://discord.com/channels/".length).split("/")

                let badMessage = false;
                console.log("channelID", channelID, "messageID", messageID)
                const channel = await client.channels.fetch(channelID);
                if (!channel || !channel.isTextBased()) return;

                const message = await channel.messages.fetch(messageID);
                if (!message) badMessage = true;

                const voice = message.attachments.first()

                if (!voice || !voice.contentType || !voice.contentType.startsWith("audio")) badMessage = true;

                if (!badMessage) {
                    const replyText = await transcribeAudio(voice!.url)
                    reply = new Discord.EmbedBuilder()
                        .setColor(0xFFFFFF)
                        .setAuthor({ name: message.author.displayName, iconURL: message.author.displayAvatarURL() })
                        .setDescription(`${replyText}`)
                        .addFields(
                            { name: "**Source**", value: `[**Jump!**](https://discord.com/channels/${interaction.guildId}/${message.channelId}/${messageID})` }
                        )
                        .setFooter({ text: "This costs me money. Please be nice" })
                } else {
                    reply = new Discord.EmbedBuilder()
                        .setColor(0xFF0000)
                        .setTitle(`Error`)
                        .setDescription(`Please make sure you linked to a valid voice message`)
                }
            }

            interaction.editReply({
                embeds: [reply]
            })
        }

        if (interaction.commandName === "ascii") {
            await interaction.deferReply()

            const message = interaction.options.getString("message")!



            try {
                const output = await figlet(message, {
                    verticalLayout: "full",
                    width: 80 // this is how wide the message can be when viewed on my monitor
                })

                if (output.length > 2000) {
                    throw new Error("Message too long")
                }

                interaction.editReply("```" + output + "```")
            } catch (err) {
                interaction.editReply("An error occured when creating your message... sowwy...\n" + err)
            }
        }
    }
});

client.login(process.env.TOKEN);