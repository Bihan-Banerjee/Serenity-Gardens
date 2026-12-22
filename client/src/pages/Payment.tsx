import api from "@/lib/axiosConfig";
import { useEffect } from "react";
import { useNavigate } from "react-router-dom";
import { Layout } from "@/components/layout";
import { Button } from "@/components/ui/button";
import { useCartStore } from "@/hooks/useCartStore";
import { useAuthStore } from "@/hooks/useAuthStore";
import { serverMessage } from "@/lib/apiError";
import { toast } from "react-hot-toast";

// The Razorpay Checkout script attaches itself to window, so the shape it is
// used with here is declared rather than inferred. Only the fields this page
// reads are described; the options bag is whatever Razorpay documents.
interface RazorpaySuccess {
  razorpay_order_id: string;
  razorpay_payment_id: string;
  razorpay_signature: string;
}

interface RazorpayFailure {
  error?: { description?: string };
}

interface RazorpayCheckout {
  open: () => void;
  on: (event: string, handler: (response: RazorpayFailure) => void) => void;
}

declare global {
  interface Window {
    Razorpay: new (options: Record<string, unknown>) => RazorpayCheckout;
  }
}

const RAZORPAY_KEY_ID =
  import.meta.env.VITE_RAZORPAY_KEY_ID || "rzp_live_RWs23oG1CwD8Lb";

export default function PaymentPage() {
  const { items: cart } = useCartStore();
  const { isAuthenticated, user } = useAuthStore();
  const navigate = useNavigate();

  const total = cart.reduce((acc, item) => acc + item.price * item.quantity, 0);

  const orderItems = () =>
    cart.map((item) => ({ id: item._id, quantity: item.quantity }));

  useEffect(() => {
    if (!isAuthenticated) {
      alert("Please log in to complete your order.");
      navigate("/login");
    }
  }, [isAuthenticated, navigate]);

  if (cart.length === 0) {
    return (
      <Layout>
        <section className="py-20 px-4">
          <div className="container mx-auto flex flex-col items-center justify-center min-h-[60vh] text-center">
            <h2 className="text-2xl md:text-3xl font-serif font-bold text-foreground mb-4">
              No items to checkout.
            </h2>
            <p className="text-muted-foreground mb-6">
              Your cart is empty. Add items and try again.
            </p>
            <Button onClick={() => navigate("/menu")}>Go Back to Shop</Button>
          </div>
        </section>
      </Layout>
    );
  }

  const handleCOD = async () => {
    try {
      await api.post("/orders", { items: orderItems() });
      useCartStore.getState().clearCart();
      toast.success("Order placed as Cash on Delivery!");
      navigate("/menu");
    } catch (err) {
      toast.error(serverMessage(err) ?? "Failed to place COD order. Please try again.");
    }
  };

  const handleRazorpayPayment = async () => {
    try {
      const { data: razorpayOrder } = await api.post("/orders/create-razorpay-order", { items: orderItems() });

      if (!razorpayOrder || !razorpayOrder.id) {
        throw new Error("Failed to create Razorpay order.");
      }

      const options = {
        key: RAZORPAY_KEY_ID,
        amount: razorpayOrder.amount,
        currency: "INR",
        name: "Serenity Gardens",
        description: "Order Payment",
        order_id: razorpayOrder.id,
        handler: async function (response: RazorpaySuccess) {
          try {
            await api.post("/orders/verify-payment", {
              razorpay_order_id: response.razorpay_order_id,
              razorpay_payment_id: response.razorpay_payment_id,
              razorpay_signature: response.razorpay_signature,
            });

            useCartStore.getState().clearCart();
            toast.success("Payment successful and order placed!");
            navigate("/menu");
          } catch (verifyErr) {
            console.error("Payment verification/Order creation failed:", verifyErr);
            toast.error("Order failed after payment. Please contact support.");
          }
        },
        prefill: {
          name: user?.name ?? undefined,
          email: user?.email ?? undefined,
        },
        theme: {
          color: "#3399cc",
        },
      };

      const rzp = new window.Razorpay(options);

      rzp.on("payment.failed", function (response: RazorpayFailure) {
        console.error("Razorpay Payment Failed:", response.error);
        // Guarded: a failure payload without an error object used to throw here
        // and replace the message with an unhandled render error.
        toast.error(`Payment failed: ${response.error?.description || 'Please try again.'}`);
      });

      rzp.open();
    } catch (err) {
      console.error("Razorpay initiation failed:", err);
      toast.error(
        serverMessage(err) ?? "Could not initiate payment. Please try again."
      );
    }
  };

  return (
    <Layout>
      <section className="py-20 px-4">
        <div className="container mx-auto max-w-2xl">
          <h1 className="font-serif text-3xl md:text-4xl font-bold text-foreground text-center mb-8">
            Secure Payment
          </h1>

          <div className="bg-card border border-border rounded-xl shadow-lg p-8 text-center space-y-6">
            <div className="space-y-2">
              <span className="text-lg font-serif font-semibold text-foreground">Order Total</span>
              <div className="text-3xl font-bold text-primary">₹{total}</div>
            </div>

            <div className="flex flex-col sm:flex-row gap-4 w-full">
              <Button
                className="w-full sm:w-auto bg-yellow-600 hover:bg-yellow-700 text-white"
                onClick={handleCOD}
              >
                Cash on Delivery
              </Button>
              <Button
                className="w-full sm:w-auto bg-blue-600 hover:bg-blue-700 text-white"
                onClick={handleRazorpayPayment}
              >
                Pay Now with Razorpay
              </Button>
            </div>

            <Button
              variant="outline"
              className="w-full"
              onClick={() => navigate("/checkout")}
            >
              ← Back to Checkout
            </Button>
          </div>
        </div>
      </section>
    </Layout>
  );
}
