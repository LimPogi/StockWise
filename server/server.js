require("dotenv").config();

const express = require("express");
const cors = require("cors");
const supabase = require("./supabaseClient");

const app = express();
const PORT = process.env.PORT || 5000;
const LOW_STOCK_THRESHOLD = Number(process.env.LOW_STOCK_THRESHOLD || 10);

app.use(cors());
app.use(express.json({ limit: "10kb" }));

function asyncRoute(handler) {
    return (req, res, next) => Promise.resolve(handler(req, res, next)).catch(next);
}
function validId(id) {
    return /^\d+$/.test(String(id));
}
function validateProduct(body) {
    const name = typeof body.name === "string" ? body.name.trim() : "";
    const category = typeof body.category === "string" ? body.category.trim() : "";
    const price = Number(body.price);
    const stock = Number(body.stock);
    if (name.length < 2) return "Product name must contain at least 2 characters.";
    if (!category) return "Category is required.";
    if (!Number.isFinite(price) || price <= 0) return "Price must be greater than zero.";
    if (!Number.isInteger(stock) || stock < 0) return "Stock must be a whole number of zero or more.";
    return null;
}
async function getProduct(id) {
    const { data, error } = await supabase.from("products").select("*").eq("id", id).maybeSingle();
    if (error) throw error;
    return data;
}

app.get("/api/health", (req, res) => res.json({ status: "ok", app: "StockWise API" }));

app.get("/api/dashboard", asyncRoute(async (req, res) => {
    const { data, error } = await supabase.from("products").select("id, stock");
    if (error) throw error;
    const products = data || [];
    res.json({
        totalProducts: products.length,
        totalStock: products.reduce((sum, p) => sum + Number(p.stock), 0),
        lowStock: products.filter(p => Number(p.stock) > 0 && Number(p.stock) <= LOW_STOCK_THRESHOLD).length,
        outOfStock: products.filter(p => Number(p.stock) === 0).length
    });
}));

app.get("/api/products", asyncRoute(async (req, res) => {
    const { data, error } = await supabase.from("products").select("*").order("id", { ascending: true });
    if (error) throw error;
    res.json(data || []);
}));

app.get("/api/products/:id", asyncRoute(async (req, res) => {
    if (!validId(req.params.id)) return res.status(400).json({ message: "Invalid product ID." });
    const product = await getProduct(req.params.id);
    if (!product) return res.status(404).json({ message: "Product not found." });
    res.json(product);
}));

app.post("/api/products", asyncRoute(async (req, res) => {
    const problem = validateProduct(req.body);
    if (problem) return res.status(400).json({ message: problem });
    const product = {
        name: req.body.name.trim(),
        category: req.body.category.trim(),
        price: Number(req.body.price),
        stock: Number(req.body.stock)
    };
    const { data, error } = await supabase.from("products").insert(product).select().single();
    if (error) throw error;
    res.status(201).json({ message: "Product added successfully.", product: data });
}));

app.put("/api/products/:id", asyncRoute(async (req, res) => {
    if (!validId(req.params.id)) return res.status(400).json({ message: "Invalid product ID." });
    const problem = validateProduct(req.body);
    if (problem) return res.status(400).json({ message: problem });
    const updates = {
        name: req.body.name.trim(),
        category: req.body.category.trim(),
        price: Number(req.body.price),
        stock: Number(req.body.stock)
    };
    const { data, error } = await supabase.from("products").update(updates).eq("id", req.params.id).select().maybeSingle();
    if (error) throw error;
    if (!data) return res.status(404).json({ message: "Product not found." });
    res.json({ message: "Product updated successfully.", product: data });
}));

app.delete("/api/products/:id", asyncRoute(async (req, res) => {
    if (!validId(req.params.id)) return res.status(400).json({ message: "Invalid product ID." });
    const { data, error } = await supabase.from("products").delete().eq("id", req.params.id).select().maybeSingle();
    if (error) throw error;
    if (!data) return res.status(404).json({ message: "Product not found." });
    res.json({ message: "Product deleted successfully." });
}));

app.get("/api/movements", asyncRoute(async (req, res) => {
    const { data, error } = await supabase
        .from("stock_movements")
        .select("id, product_id, movement_type, quantity, note, created_at, products(name, category)")
        .order("created_at", { ascending: false })
        .limit(200);
    if (error) throw error;
    res.json(data || []);
}));

app.post("/api/movements", asyncRoute(async (req, res) => {
    const productId = Number(req.body.productId);
    const quantity = Number(req.body.quantity);
    const type = req.body.type;
    const note = typeof req.body.note === "string" ? req.body.note.trim().slice(0, 250) : "";
    if (!Number.isInteger(productId) || productId <= 0) return res.status(400).json({ message: "Choose a valid product." });
    if (!Number.isInteger(quantity) || quantity <= 0) return res.status(400).json({ message: "Quantity must be a positive whole number." });
    if (!["IN", "OUT"].includes(type)) return res.status(400).json({ message: "Movement type must be IN or OUT." });

    const product = await getProduct(productId);
    if (!product) return res.status(404).json({ message: "Product not found." });
    const currentStock = Number(product.stock);
    if (type === "OUT" && quantity > currentStock) {
        return res.status(400).json({ message: `Not enough stock. Only ${currentStock} unit(s) available.` });
    }
    const newStock = type === "IN" ? currentStock + quantity : currentStock - quantity;

    const { data: updated, error: updateError } = await supabase
        .from("products").update({ stock: newStock }).eq("id", productId).select().single();
    if (updateError) throw updateError;

    const { data: movement, error: movementError } = await supabase
        .from("stock_movements")
        .insert({ product_id: productId, movement_type: type, quantity, note: note || null })
        .select("id, product_id, movement_type, quantity, note, created_at")
        .single();

    if (movementError) {
        // Attempt to roll back the stock update if movement logging fails.
        await supabase.from("products").update({ stock: currentStock }).eq("id", productId);
        throw movementError;
    }
    res.status(201).json({ message: `Stock ${type === "IN" ? "added" : "removed"} successfully.`, product: updated, movement });
}));

app.get("/api/notifications", asyncRoute(async (req, res) => {
    const { data, error } = await supabase.from("products").select("id, name, category, stock").order("name");
    if (error) throw error;
    const alerts = (data || []).filter(p => Number(p.stock) <= LOW_STOCK_THRESHOLD).map(p => ({
        id: p.id,
        productId: p.id,
        name: p.name,
        category: p.category,
        stock: Number(p.stock),
        severity: Number(p.stock) === 0 ? "critical" : "warning",
        message: Number(p.stock) === 0 ? "This product is out of stock." : `Only ${p.stock} unit(s) remaining.`
    }));
    res.json({ threshold: LOW_STOCK_THRESHOLD, unreadCount: alerts.length, alerts });
}));

app.use((req, res) => res.status(404).json({ message: "API endpoint not found." }));
app.use((err, req, res, next) => {
    console.error("API error:", err);
    res.status(500).json({ message: "Something went wrong on the server.", detail: process.env.NODE_ENV === "development" ? err.message : undefined });
});

app.listen(PORT, () => console.log(`StockWise API running at http://localhost:${PORT}`));
